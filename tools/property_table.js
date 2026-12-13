'use strict';
// Writes config/property_table.csv from the engine's board + rounded rent table.
const fs = require('fs'); const path = require('path');
const E = require('../src/engine');
const COLORS = ['Green', 'Teal', 'Purple', 'Brown', 'Orange', 'Magenta', 'Red', 'Yellow'];
const OFFICE_COST = [50, 50, 100, 100, 150, 150, 200, 200];
const rt = E.makeRentTable();
const rows = [['Tile', 'Color', 'Brand', 'State', 'Price', 'Rent', 'Set rent', 'Office cost', 'Office rent']];
E.TILES.forEach((t, i) => { if (t.t === 'prop') rows.push([i, COLORS[t.g], t.brand, t.state, t.price, rt[i].base, rt[i].base * 2, OFFICE_COST[t.g] * 3, rt[i].office]); });
fs.writeFileSync(path.join(__dirname, '../config/property_table.csv'), rows.map((r) => r.join(',')).join('\n') + '\n');
console.log('wrote', rows.length - 1, 'properties');
