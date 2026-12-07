import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { saveEntity } from '../server/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(__dirname, '../public/camera_views/site_camera_manifest.json');

async function sync() {
  console.log('Reading manifest from:', manifestPath);
  const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const siteMeta = {
    '80_strand': {
      id: 'site_80_strand',
      site_name: '80 Strand',
      client_company: '80 Strand Commercial',
      platform_name: 'HikCentral / DSS Pro',
      physical_address: '80 Strand Street, Cape Town CBD',
      monitoring_schedule: '24/7 Priority Guard & Response'
    },
    'neighborhood_estate': {
      id: 'site_s8do7zg2',
      site_name: 'The Neighborhood Estate',
      client_company: 'The Neighborhood Estate HOA',
      platform_name: 'HikCentral Professional',
      physical_address: 'Linksfield, Johannesburg',
      monitoring_schedule: '24/7 Priority Armed Response'
    },
    'the_willow_estate': {
      id: 'site_willow_estate',
      site_name: 'The Willow Estate',
      client_company: 'The Willow Estate HOA',
      platform_name: 'Dahua DSS Pro',
      physical_address: 'Pretoria East',
      monitoring_schedule: '24/7 Perimeter Guard'
    },
    'inospace_allandale': {
      id: 'site_foc0fmsk',
      site_name: 'INOSPACE ALLANDALE EXCHANGE',
      client_company: 'Inospace Industrial Parks',
      platform_name: 'HikCentral / DSS Pro',
      physical_address: 'Allandale Road, Midrand',
      monitoring_schedule: '24/7 Logistics & Perimeter'
    },
    'fairprice_hazyview': {
      id: 'site_fp_hazyview',
      site_name: 'Fair Price Hazyview',
      client_company: 'Fairprice Retail Group',
      platform_name: 'Dahua DSS Pro',
      physical_address: 'Main Road, Hazyview, Mpumalanga',
      monitoring_schedule: '24/7 Armed Response & Retail Dispatch'
    }
  };

  let totalCamsSynced = 0;

  for (const [key, siteData] of Object.entries(data)) {
    const meta = siteMeta[key] || {
      id: siteData.site_id,
      site_name: siteData.site_name,
      client_company: siteData.client_company,
      platform_name: siteData.platform_name
    };

    console.log(`Syncing Site: ${meta.site_name} (${meta.id})...`);
    await saveEntity('Site', meta);

    for (const cam of siteData.cameras) {
      await saveEntity('Camera', {
        id: cam.id,
        site_id: meta.id,
        site_name: meta.site_name,
        camera_name: cam.camera_name,
        camera_number: cam.camera_number,
        camera_status: cam.camera_status || 'Active',
        camera_type: cam.camera_type || 'IP Camera (IVS)',
        camera_view_url: cam.camera_view_url,
        camera_view_day_url: cam.camera_view_day_url,
        camera_view_night_url: cam.camera_view_night_url,
        has_baked_rules: true,
        rule_type: cam.rule_type,
        rule_label: cam.rule_label,
        instructions: cam.instructions,
        adjustments: cam.adjustments,
        direction: cam.direction || 'A ⇄ B'
      });
      totalCamsSynced++;
    }
    console.log(`  -> Synced ${siteData.cameras.length} cameras.`);
  }

  console.log(`\nDONE: Synced ${Object.keys(data).length} sites and ${totalCamsSynced} real cameras to Neon DB.`);
  process.exit(0);
}

sync().catch(err => {
  console.error('Sync failed:', err);
  process.exit(1);
});
