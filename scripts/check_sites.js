import { getEntities } from '../server/db.js';

async function main() {
  const sites = await getEntities('Site');
  console.log('Total Sites in DB:', sites.length);
  sites.forEach((s) => {
    const n = (s.site_name || '').toLowerCase();
    if (
      n.includes('neigh') ||
      n.includes('strand') ||
      n.includes('willow') ||
      n.includes('fair') ||
      n.includes('inospace') ||
      n.includes('normet') ||
      n.includes('onelogix') ||
      n.includes('refinery')
    ) {
      console.log(`[Site] id: ${s.id} | name: ${s.site_name} | client: ${s.client_company} | platform_id: ${s.platform_id}`);
    }
  });

  const cameras = await getEntities('Camera');
  console.log('Total Cameras in DB:', cameras.length);
  const camsBySite = {};
  cameras.forEach(c => {
    camsBySite[c.site_id] = (camsBySite[c.site_id] || 0) + 1;
  });
  console.log('Cameras by site sample:', Object.entries(camsBySite).slice(0, 10));
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
