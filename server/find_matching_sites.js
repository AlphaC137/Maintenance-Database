import { getEntities } from './db.js';

async function main() {
  const sites = await getEntities('Site');
  const targets = ['neighborhood', 'neighbourhood', 'willow', 'strand', 'fairprice', 'fair price', 'hazyview', 'allandale', 'autozone', 'continental'];
  const matches = sites.filter(s => targets.some(t => (s.site_name || '').toLowerCase().includes(t) || (s.client_company || '').toLowerCase().includes(t)));
  console.log('Matching sites in DB:', matches.length);
  matches.forEach(s => console.log(`  ID: ${s.id} | Name: '${s.site_name}' | Client: '${s.client_company}'`));
  process.exit(0);
}
main().catch(console.error);
