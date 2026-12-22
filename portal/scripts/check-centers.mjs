import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
for (const line of fs.readFileSync(path.resolve(__dirname, '../.env.local'), 'utf8').split('\n')) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const i = t.indexOf('=');
  if (i > 0) process.env[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
}
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const { data: clients } = await supabase.from('clients').select('id, data');
console.log(`${clients?.length || 0} clientes\n`);
let total = 0, withAddr = 0;
for (const c of clients || []) {
  const d = c.data;
  for (const ct of d.centers || []) {
    total++;
    if (ct.address && ct.address.trim()) withAddr++;
    if (withAddr <= 8 || !ct.address) console.log(`${d.name} | ${ct.name} | dir="${ct.address || '(vacía)'}"`);
  }
}
console.log(`\nTotal centros: ${total} | con dirección: ${withAddr} | vacías: ${total - withAddr}`);
