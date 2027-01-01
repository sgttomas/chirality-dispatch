import { readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { relative, resolve } from 'node:path';
import ts from 'typescript';

const config = ts.getParsedCommandLineOfConfigFile(
  'tsconfig.json',
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(error) {
      throw Error(String(error.messageText));
    },
  },
);
if (config.errors.length) throw Error(String(config.errors[0].messageText));
const files = config.fileNames.map((file) => relative('.', file));
const edges = [];
const comments = [];
for (const [path, text] of Object.entries(JSON.parse(readFileSync(0, 'utf8')))) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  const seen = new Set();

  function record(specifier, kind) {
    if (!specifier || !ts.isStringLiteralLike(specifier)) {
      edges.push([path, '<computed import>', kind]);
      return;
    }
    const name = specifier.text;
    let target;
    if (isBuiltin(name)) target = 'node:' + name.replace(/^node:/, '');
    else if (kind === 'url') target = relative('.', resolve(path, '..', name));
    else {
      const result = ts.resolveModuleName(
        name,
        resolve(path),
        config.options,
        ts.sys,
        undefined,
        undefined,
        ts.ModuleKind.ESNext,
      ).resolvedModule;
      if (result?.isExternalLibraryImport) target = result.packageId?.name ?? name;
      else if (result) target = relative('.', result.resolvedFileName);
    }
    edges.push([path, target ?? '<unresolved import>', kind]);
  }

  function visit(node) {
    if (ts.isImportDeclaration(node))
      record(node.moduleSpecifier, node.importClause?.isTypeOnly ? 'type' : 'import');
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) record(node.moduleSpecifier, 'export');
    if (ts.isImportTypeNode(node)) record(node.argument.literal, 'type');
    if (ts.isExternalModuleReference(node)) record(node.expression, 'import');
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        node.expression.getText(file) === 'require')
    ) {
      record(node.arguments[0], 'call');
    }
    if (
      ts.isNewExpression(node) &&
      node.expression.getText(file) === 'URL' &&
      node.arguments?.[1]?.getText(file) === 'import.meta.url'
    ) {
      record(node.arguments[0], 'url');
    }
    for (const ranges of [ts.getLeadingCommentRanges, ts.getTrailingCommentRanges]) {
      for (const { pos, end } of ranges(text, node.pos) ?? []) {
        if (seen.has(pos)) continue;
        seen.add(pos);
        comments.push([path, file.getLineAndCharacterOfPosition(pos).line + 1, text.slice(pos, end)]);
      }
    }
    for (const child of node.getChildren(file)) visit(child);
  }
  visit(file);
}
console.log(JSON.stringify({ files, edges, comments }));
