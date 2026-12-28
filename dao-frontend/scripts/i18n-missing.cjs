// Liste les textes français des écrans publics, Client et Artisan absents du dictionnaire tunisien.
// Usage : npm run i18n:missing            (résumé par fichier)
//         npm run i18n:missing -- --json  (liste complète, pour traduire)
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
// Hors périmètre : Admin et Gestionnaire, bureaux d'études, textes contractuels et légaux, données de la démonstration.
const outside = new RegExp([
  'app/(app/(dao|engineering|execution)|api|conditions|confidentialite|mentions-legales|auth/activate-staff)/',
  'components/(backoffice|referential|prices)/', 'components/(Oce|LegalPage|ProfessionalDossierReview|StaffInvite)',
  'components/settings/(Admin|Manager)', 'components/simulator/SimulatorRatesAdmin', 'components/reviews/ModerationQueue',
  'components/support/SupportQueue', 'components/contracts/SignatureReadiness', 'components/commission/Commission', 'NativeExecutionTablePrototype', 'mock-data',
  'lib/(backoffice|integrations|legal|referential|i18n/)', 'demo-runtime/', 'app/demo/chantier',
].join('|'));

const files = [];
function collect(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(file);
    else if (/\.tsx?$/.test(entry.name) && !outside.test(path.relative(root, file))) files.push(file);
  }
}
for (const dir of ['app', 'components', 'lib']) collect(path.join(root, dir));
// Modules partagés du serveur importés par ces écrans : libellés d'état, titres, messages.
const shared = new Set(['simulator/engine']);
for (const file of [...files]) for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(/dao-backend\/src\/([\w/-]+)/g)) if (!/^server\//.test(name)) shared.add(name);
for (const name of shared) { const file = path.join(root, '../dao-backend/src', `${name}.ts`); if (fs.existsSync(file)) files.push(file); }

const found = new Map();
const letters = text => /[A-Za-zÀ-ÿ]{2}/.test(text.replace(/\{\}/g, ''));
function add(text, file) {
  const key = text.replace(/\s+/g, ' ').trim();
  if (letters(key) && !found.has(key)) found.set(key, path.relative(root, file));
}
const technical = /\b(flex|grid|block|hidden|absolute|relative|rounded|border|bg-|text-|px-|py-|p-|m[tblrxy]?-|gap-|w-|h-|min-|max-|space-|font-|hover:|sm:|md:|lg:)|[a-z]_[a-z]|^[a-z-]+$|^[\w$.]+[(=](?!s\))|^(https?:|\/(?! )|#|\.)|[{}<>]=|^[MmLHVC][\d., -]|^[A-Za-z]+$(?<![A-ZÀ-Ý][a-zà-ÿ]+)/;
const sentence = text => /[A-Za-zÀ-ÿ]/.test(text) && !technical.test(text.trim());

for (const file of files) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  (function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      let run = '';
      const flush = () => { add(run, file); run = ''; };
      for (const child of node.children) {
        if (ts.isJsxText(child)) run += child.text.replace(/\s*\n\s*/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&apos;/g, "'");
        else if (ts.isJsxExpression(child)) {
          if (!child.expression) continue;
          if (ts.isStringLiteral(child.expression)) run += child.expression.text;
          else if (/<[A-Za-z>]/.test(child.expression.getText())) flush();
          else run += '{}';
        } else flush();
      }
      flush();
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const parent = node.parent;
      const attribute = ts.isJsxAttribute(parent) ? parent.name.getText() : '';
      const compared = ts.isBinaryExpression(parent) && /[!=]==?/.test(parent.operatorToken.getText());
      const key = (ts.isPropertyAssignment(parent) && parent.name === node) || ts.isElementAccessExpression(parent) || ts.isCaseClause(parent);
      if (!compared && !key && !/^(className|href|src|id|htmlFor|d|name|type|key|role|variant|tone|data-.*|autoComplete|inputMode|viewBox|fill|stroke|pattern)$/.test(attribute) && sentence(node.text)) add(node.text, file);
    }
    if (ts.isTemplateExpression(node)) {
      const text = node.head.text + node.templateSpans.map(span => '{}' + span.literal.text).join('');
      if (sentence(text.replace(/\{\}/g, ' ').trim())) add(text, file);
    }
    ts.forEachChild(node, visit);
  })(source);
}

const dictionary = JSON.parse(fs.readFileSync(path.join(root, 'lib/i18n/ar-tn.json'), 'utf8'));
const missing = [...found].filter(([text]) => !(text in dictionary));
if (process.argv.includes('--json')) console.log(JSON.stringify(missing));
else {
  const byFile = {};
  for (const [, file] of missing) byFile[file] = (byFile[file] ?? 0) + 1;
  for (const [file, count] of Object.entries(byFile).sort((a, b) => b[1] - a[1])) console.log(String(count).padStart(5), file);
  console.log(`${missing.length} texte(s) sans traduction sur ${found.size}.`);
}
