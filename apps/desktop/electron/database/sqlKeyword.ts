/** Returns the first keyword of a statement in upper case, skipping whitespace and SQL comments. */
export function firstSqlKeyword(sql: string): string {
    let i = 0;
    while (i < sql.length) {
        const ch = sql[i];
        if (/\s/.test(ch)) {
            i++;
        } else if (sql.startsWith("--", i)) {
            const end = sql.indexOf("\n", i);
            i = end === -1 ? sql.length : end + 1;
        } else if (sql.startsWith("/*", i)) {
            const end = sql.indexOf("*/", i + 2);
            i = end === -1 ? sql.length : end + 2;
        } else {
            break;
        }
    }
    const match = /^[A-Za-z]+/.exec(sql.slice(i));
    return match ? match[0].toUpperCase() : "";
}
