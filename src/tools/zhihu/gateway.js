import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RESULT_BYTES = 8 * 1024;
const KILL_GRACE_MS = 3_000;
const STDERR_TAIL_BYTES = 300;
const STDOUT_HARD_CAP_FACTOR = 4;
const TRUNCATION_NOTE = '结果已截断，可用更精确的 query 或更小的 count 重新检索';
/** Runs `zhihu-cli` and normalizes its output into a tool result. `call` never throws. */
export class ZhihuCliGateway {
    cliPath;
    homeDir;
    timeoutMs;
    maxResultBytes;
    injectedRunner;
    constructor(options = {}) {
        this.homeDir = options.homeDir ?? process.env.ZHIHU_CLI_HOME;
        const resolved = options.cliPath ?? (this.homeDir === undefined
            ? undefined
            : join(this.homeDir, 'current', binaryName()));
        if (resolved === undefined) {
            throw new TypeError('zhihu-cli path is unknown: pass cliPath or homeDir, or set ZHIHU_CLI_HOME');
        }
        this.cliPath = resolved;
        this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        this.maxResultBytes = options.maxResultBytes ?? DEFAULT_MAX_RESULT_BYTES;
        this.injectedRunner = options.runner;
    }
    get path() {
        return this.cliPath;
    }
    /** Reads the daily quota table; throws so `QuotaGuard` can degrade to "no guard". */
    async readQuota() {
        const result = await this.call(['quota']);
        if (!result.ok)
            throw new Error(result.error.message);
        const rows = Array.isArray(result.data) ? result.data : [];
        return rows.flatMap(row => {
            if (!isRecord(row))
                return [];
            const apiId = row.APIID;
            const total = Number(row.TotalQuota);
            const used = Number(row.TotalUsed);
            const remaining = Number(row.RemainingQuota);
            if (typeof apiId !== 'string' || !Number.isFinite(total))
                return [];
            return [{
                    apiId,
                    total,
                    used: Number.isFinite(used) ? used : 0,
                    remaining: Number.isFinite(remaining) ? remaining : Math.max(0, total - (Number.isFinite(used) ? used : 0)),
                }];
        });
    }
    async call(args, options = {}) {
        const runner = this.injectedRunner ?? this.defaultRunner();
        if (this.injectedRunner === undefined && !existsSync(this.cliPath)) {
            return {
                ok: false,
                error: { code: 'CLI_NOT_FOUND', message: 'zhihu-cli is not installed where the app expects it' },
            };
        }
        const argv = [...args, '--timeout', `${Math.ceil(this.timeoutMs / 1000)}s`];
        let run;
        try {
            run = await runner(argv, options.signal === undefined ? {} : { signal: options.signal });
        }
        catch (error) {
            if (options.signal?.aborted === true) {
                return { ok: false, error: { code: 'CLI_ABORTED', message: 'zhihu-cli call was cancelled' } };
            }
            return { ok: false, error: { code: 'CLI_SPAWN_FAILED', message: messageOf(error) } };
        }
        const payload = parseJson(run.stdout);
        if (payload === undefined) {
            const detail = redactTail(run.stderr);
            const code = run.code === null
                ? 'CLI_KILLED'
                : run.code === 0 ? 'CLI_BAD_OUTPUT' : `CLI_EXIT_${run.code}`;
            return {
                ok: false,
                error: {
                    code,
                    message: detail.length > 0 ? detail : 'zhihu-cli returned output that is not JSON',
                },
            };
        }
        const unwrapped = unwrapEnvelope(payload);
        if (unwrapped.kind === 'error')
            return { ok: false, error: unwrapped.error };
        return this.limit(unwrapped.data);
    }
    /**
     * Caps the size of the *serialized tool message*, not the payload, because the tool registry
     * re-stringifies the result and escaping can double the byte count.
     */
    limit(data) {
        const plain = { ok: true, data };
        let serializedData;
        try {
            serializedData = JSON.stringify(data) ?? 'null';
        }
        catch {
            serializedData = String(data);
        }
        if (fits(plain, this.maxResultBytes))
            return plain;
        let length = Math.min(serializedData.length, this.maxResultBytes);
        for (let attempt = 0; attempt < 16 && length > 0; attempt += 1) {
            const candidate = {
                ok: true,
                truncated: true,
                data: `${sliceSafe(serializedData, length)}\n…[truncated]`,
                note: TRUNCATION_NOTE,
            };
            const bytes = byteLength(JSON.stringify(candidate));
            if (bytes <= this.maxResultBytes)
                return candidate;
            length = Math.floor(length * (this.maxResultBytes / bytes) * 0.9);
        }
        return { ok: true, truncated: true, data: '…[truncated]', note: TRUNCATION_NOTE };
    }
    defaultRunner() {
        const cliPath = this.cliPath;
        const homeDir = this.homeDir;
        const killAfterMs = this.timeoutMs + KILL_GRACE_MS;
        const stdoutCap = this.maxResultBytes * STDOUT_HARD_CAP_FACTOR;
        return (args, options) => new Promise((resolve, reject) => {
            const env = homeDir === undefined ? process.env : { ...process.env, ZHIHU_CLI_HOME: homeDir };
            const child = spawn(cliPath, [...args], {
                env,
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe'],
                ...(options.signal === undefined ? {} : { signal: options.signal }),
            });
            let stdout = '';
            let stderr = '';
            let settled = false;
            let killTimer;
            let settleTimer;
            const finish = (result) => {
                if (settled)
                    return;
                settled = true;
                if (killTimer !== undefined)
                    clearTimeout(killTimer);
                if (settleTimer !== undefined)
                    clearTimeout(settleTimer);
                resolve(result);
            };
            killTimer = setTimeout(() => {
                child.kill();
                // A child that ignores the signal would otherwise leave this promise pending forever.
                settleTimer = setTimeout(() => { finish({ stdout, stderr, code: null }); }, KILL_GRACE_MS);
                settleTimer.unref?.();
            }, killAfterMs);
            killTimer.unref?.();
            child.stdout?.setEncoding('utf8');
            child.stderr?.setEncoding('utf8');
            child.stdout?.on('data', (chunk) => {
                if (stdout.length >= stdoutCap)
                    return;
                stdout += chunk;
                if (stdout.length >= stdoutCap) {
                    stdout = stdout.slice(0, stdoutCap);
                    child.kill();
                }
            });
            child.stderr?.on('data', (chunk) => {
                stderr = (stderr + chunk).slice(-STDERR_TAIL_BYTES * 4);
            });
            child.on('error', (error) => {
                if (settled)
                    return;
                settled = true;
                if (killTimer !== undefined)
                    clearTimeout(killTimer);
                if (settleTimer !== undefined)
                    clearTimeout(settleTimer);
                reject(error);
            });
            child.on('close', (code) => { finish({ stdout, stderr, code }); });
        });
    }
}
/**
 * zhihu-cli uses two envelopes: `{ok, data, error}` for local commands such as auth/status,
 * and `{Code, Message, Data}` for open-platform commands such as hot and search.
 * Anything else is passed through, except shapes that clearly carry an error.
 */
function unwrapEnvelope(payload) {
    if (!isRecord(payload))
        return { kind: 'ok', data: payload };
    if (typeof payload.ok === 'boolean') {
        if (payload.ok)
            return { kind: 'ok', data: 'data' in payload ? payload.data : payload };
        const error = isRecord(payload.error) ? payload.error : {};
        return {
            kind: 'error',
            error: {
                code: typeof error.code === 'string' ? error.code : 'CLI_ERROR',
                message: typeof error.message === 'string' ? error.message : 'zhihu-cli reported an error',
            },
        };
    }
    const rawCode = payload.Code ?? payload.code;
    if (rawCode !== undefined) {
        const code = typeof rawCode === 'number' ? rawCode : Number(rawCode);
        if (Number.isFinite(code)) {
            if (code === 0)
                return { kind: 'ok', data: 'Data' in payload ? payload.Data : payload };
            const message = payload.Message ?? payload.message;
            return {
                kind: 'error',
                error: {
                    code: `CLI_CODE_${code}`,
                    message: typeof message === 'string' && message.length > 0 ? message : 'zhihu-cli reported an error',
                },
            };
        }
        return {
            kind: 'error',
            error: { code: 'CLI_BAD_CODE', message: `zhihu-cli returned an unparseable status code: ${String(rawCode)}` },
        };
    }
    const rawError = payload.error ?? payload.Error;
    if (rawError !== undefined) {
        const error = isRecord(rawError) ? rawError : {};
        return {
            kind: 'error',
            error: {
                code: typeof error.code === 'string' ? error.code : 'CLI_ERROR',
                message: typeof error.message === 'string' ? error.message : 'zhihu-cli reported an error',
            },
        };
    }
    return { kind: 'ok', data: payload };
}
function fits(value, maxBytes) {
    try {
        return byteLength(JSON.stringify(value) ?? 'null') <= maxBytes;
    }
    catch {
        return false;
    }
}
function byteLength(value) {
    return Buffer.byteLength(value, 'utf8');
}
/** Slice by code units but never leave a lone surrogate behind. */
function sliceSafe(value, length) {
    let end = Math.min(length, value.length);
    if (end > 0 && end < value.length) {
        const last = value.charCodeAt(end - 1);
        if (last >= 0xd800 && last <= 0xdbff)
            end -= 1;
    }
    return value.slice(0, end);
}
function redactTail(stderr) {
    const redacted = stderr.replace(/[A-Za-z0-9_-]{24,}/gu, '[redacted]');
    const buffer = Buffer.from(redacted, 'utf8');
    const tail = buffer.subarray(Math.max(0, buffer.length - STDERR_TAIL_BYTES)).toString('utf8');
    return tail.trim();
}
function binaryName() {
    return process.platform === 'win32' ? 'zhihu-cli.exe' : 'zhihu-cli';
}
function parseJson(text) {
    const trimmed = text.trim();
    if (trimmed.length === 0)
        return undefined;
    try {
        return JSON.parse(trimmed);
    }
    catch {
        return undefined;
    }
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function messageOf(error) {
    return error instanceof Error ? error.message : String(error);
}
//# sourceMappingURL=gateway.js.map