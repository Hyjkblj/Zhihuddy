export class SystemPromptBuilder {
    sections = [];
    add(section) {
        if (this.sections.some(existing => existing.id === section.id)) {
            throw new Error(`Duplicate system prompt section: ${section.id}`);
        }
        this.sections.push(section);
    }
    build(overrideSections) {
        const sections = overrideSections ?? this.sections;
        const ids = new Set();
        for (const section of sections) {
            if (ids.has(section.id))
                throw new Error(`Duplicate system prompt section: ${section.id}`);
            ids.add(section.id);
        }
        return sections
            .map((section, index) => ({ section, index }))
            .sort((left, right) => (left.section.priority ?? 0) - (right.section.priority ?? 0)
            || left.index - right.index)
            .map(({ section }) => section.content.trim())
            .filter(content => content.length > 0)
            .join('\n');
    }
}
//# sourceMappingURL=builder.js.map