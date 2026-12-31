/** What a text literal says: without its quotes, and with one quote for two (LEX-026). */
export const literalValue = (written: string) => written.replace(/^'|'$/g, '').replace(/''/g, "'");
