const { chromium } = require('playwright');
const fs = require('fs');
const https = require('https');
const path = require('path');

const HANDLE = 'centrodeestudiosaval';
const ASSETS = path.join(__dirname, 'assets');

if (!fs.existsSync(ASSETS)) fs.mkdirSync(ASSETS, { recursive: true });

function downloadImage(url, filepath) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(filepath);
    const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.instagram.com/' } }, res => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        file.close();
        return downloadImage(res.headers.location, filepath).then(resolve).catch(reject);
      }
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(filepath); });
    });
    req.on('error', err => { file.close(); reject(err); });
  });
}

async function scrape() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 900 },
    locale: 'es-ES',
  });

  const page = await context.newPage();
  console.log(`Accediendo a instagram.com/${HANDLE} ...`);
  await page.goto(`https://www.instagram.com/${HANDLE}/`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(3000);

  const loginRequired = await page.$('input[name="username"]') !== null;
  if (loginRequired) { console.log('NECESITA_LOGIN'); await browser.close(); return null; }

  const data = await page.evaluate(() => ({
    fullTitle: document.title,
    ogTitle:   document.querySelector('meta[property="og:title"]')?.getAttribute('content') || '',
    ogDesc:    document.querySelector('meta[property="og:description"]')?.getAttribute('content') || '',
    ogImage:   document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '',
    metaDesc:  document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
  }));

  const postImages = await page.evaluate(() => {
    const imgs = [];
    document.querySelectorAll('img').forEach(img => {
      if (img.src && img.src.includes('instagram') && img.width > 100)
        imgs.push({ src: img.src, alt: img.alt, width: img.width, height: img.height });
    });
    return imgs;
  });

  const pageText = await page.evaluate(() => document.body.innerText.substring(0, 3000));

  await page.screenshot({ path: path.join(__dirname, 'screenshot.png') });
  await browser.close();

  // Download profile image
  let profileImagePath = '';
  if (data.ogImage) {
    try {
      profileImagePath = path.join(ASSETS, 'profile.jpg');
      await downloadImage(data.ogImage, profileImagePath);
      console.log('Foto de perfil descargada.');
      profileImagePath = 'assets/profile.jpg';
    } catch (e) { console.log('Error descargando perfil:', e.message); profileImagePath = ''; }
  }

  // Download post images
  const posts = postImages.filter(i => !i.alt.toLowerCase().includes('perfil') && i.width > 150);
  let downloadedPosts = [];
  for (let i = 0; i < Math.min(posts.length, 9); i++) {
    try {
      const dest = path.join(ASSETS, `post${i+1}.jpg`);
      await downloadImage(posts[i].src, dest);
      console.log(`Post ${i+1} descargado.`);
      downloadedPosts.push({ path: `assets/post${i+1}.jpg`, alt: posts[i].alt });
    } catch (e) { console.log(`Error post ${i+1}:`, e.message); }
  }

  const result = { handle: HANDLE, ...data, profileImagePath, posts: downloadedPosts, pageText };
  fs.writeFileSync(path.join(__dirname, 'instagram_data.json'), JSON.stringify(result, null, 2));
  console.log('Datos guardados en instagram_data.json');
  return result;
}

scrape().catch(err => { console.error('ERROR:', err.message); process.exit(1); });
