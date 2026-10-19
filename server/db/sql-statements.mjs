// Migrations use semicolon-separated statements, including single-statement
// triggers. Ignore separators inside SQL strings, identifiers and comments.
export function splitSqlStatements(sql) {
  const statements = [];
  let current = "", quote = null, comment = null;
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i], next = sql[i + 1];
    if (comment === "line") {
      if (char === "\n") { comment = null; current += "\n"; }
      continue;
    }
    if (comment === "block") {
      if (char === "*" && next === "/") { comment = null; current += " "; i++; }
      continue;
    }
    if (quote) {
      current += char;
      if (char === "\\") { current += next ?? ""; i++; }
      else if (char === quote) {
        if (next === quote) { current += next; i++; }
        else quote = null;
      }
      continue;
    }
    if (["'", '"', "`"].includes(char)) { quote = char; current += char; }
    else if (char === "#" || (char === "-" && next === "-" && /\s/u.test(sql[i + 2] || "\n"))) {
      comment = "line"; current += " "; if (char === "-") i++;
    } else if (char === "/" && next === "*") {
      if (sql[i + 2] === "!") throw new Error("Executable SQL comments are unsupported in migrations");
      comment = "block"; current += " "; i++;
    } else if (char === ";") { if (current.trim()) statements.push(current.trim()); current = ""; }
    else current += char;
  }
  if (quote || comment === "block") throw new Error("Unterminated migration SQL string or comment");
  if (current.trim()) statements.push(current.trim());
  return statements;
}
