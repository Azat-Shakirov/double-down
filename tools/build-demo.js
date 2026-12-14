'use strict';
// Builds demo/index.html: inlines src/engine.js into demo/template.html so the page is one self-contained file.
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const engine = fs.readFileSync(path.join(root, 'src/engine.js'), 'utf8');
const tpl = fs.readFileSync(path.join(root, 'demo/template.html'), 'utf8');
const states = fs.readFileSync(path.join(root, 'src/states.json'), 'utf8').trim();
if (engine.includes('</script')) throw new Error('engine contains </script, cannot inline');
const wrapped = '(function () { const module = { exports: {} };\n' + engine + '\nreturn module.exports; })()';
fs.writeFileSync(path.join(root, 'demo/index.html'), tpl.replace('/*ENGINE*/', () => wrapped).replace('/*STATES*/', () => states));
console.log('wrote demo/index.html', (fs.statSync(path.join(root, 'demo/index.html')).size / 1024).toFixed(0) + ' KB');
