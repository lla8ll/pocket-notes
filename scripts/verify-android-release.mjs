import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { X509Certificate, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

function requireCheck(condition, message) {
  if (!condition) throw new Error(message);
}

function fingerprint(value) {
  if (typeof value !== 'string') return null;
  const hex = value.replaceAll(':', '').toLowerCase();
  return /^[0-9a-f]{64}$/.test(hex) ? hex : null;
}

export function releaseMetadata(manifest, assetlinks) {
  const { packageId, appVersionCode } = manifest;
  requireCheck(manifest.appVersion == null || manifest.appVersionName == null || manifest.appVersion === manifest.appVersionName, 'Conflicting Android version fields');
  const appVersionName = manifest.appVersion ?? manifest.appVersionName;
  requireCheck(packageId === 'com.threebot.pocketnotes', 'Unexpected TWA package ID');
  requireCheck(typeof appVersionName === 'string' && /^\d+\.\d+\.\d+$/.test(appVersionName), 'Android release needs a numeric semantic version');
  requireCheck(Number.isSafeInteger(appVersionCode) && appVersionCode > 0, 'Invalid TWA version code');
  requireCheck(Array.isArray(assetlinks), 'Invalid assetlinks');
  const pins = assetlinks.filter((entry) => Array.isArray(entry?.relation) && entry.relation.includes('delegate_permission/common.handle_all_urls')
    && entry?.target?.namespace === 'android_app' && entry.target.package_name === packageId
    && Array.isArray(entry.target.sha256_cert_fingerprints))
    .flatMap((entry) => entry.target.sha256_cert_fingerprints).map(fingerprint).filter(Boolean);
  requireCheck(pins.length > 0, 'No assetlinks certificate for the TWA package');
  return { packageId, appVersionName, appVersionCode, pins, tag: `v${appVersionName}` };
}

export function singleCertificateFingerprint(output) {
  const value = String(output);
  const blocks = [...value.matchAll(/-----BEGIN CERTIFICATE-----\s*([A-Za-z0-9+/=\s]+?)\s*-----END CERTIFICATE-----/g)];
  const begins = (value.match(/-----BEGIN CERTIFICATE-----/g) || []).length;
  const ends = (value.match(/-----END CERTIFICATE-----/g) || []).length;
  requireCheck(blocks.length > 0 && blocks.length === begins && blocks.length === ends, 'Missing or malformed certificate PEM');
  const fingerprints = new Set(blocks.map((match) => {
    const base64 = match[1].replace(/\s/g, '');
    const der = Buffer.from(base64, 'base64');
    requireCheck(der.toString('base64') === base64, 'Malformed certificate base64');
    const certificate = new X509Certificate(der);
    requireCheck(certificate.raw.equals(der), 'Malformed certificate DER');
    return createHash('sha256').update(certificate.raw).digest('hex');
  }));
  requireCheck(fingerprints.size === 1, 'Unexpected distinct certificates');
  return [...fingerprints][0];
}

export function verifyReleaseIdentity(metadata, { apkBadging, apkSignerPem, aabPackage, aabVersionCode, aabVersionName, aabCertificatePem, aabSignature }) {
  const apk = String(apkBadging).match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m);
  requireCheck(apk && apk[1] === metadata.packageId && Number(apk[2]) === metadata.appVersionCode
    && apk[3] === metadata.appVersionName, 'APK package or version does not match TWA manifest');
  requireCheck(String(aabPackage).trim() === metadata.packageId && String(aabVersionCode).trim() === String(metadata.appVersionCode)
    && String(aabVersionName).trim() === metadata.appVersionName, 'AAB package or version does not match TWA manifest');
  const apkPin = singleCertificateFingerprint(apkSignerPem);
  const aabPin = singleCertificateFingerprint(aabCertificatePem);
  requireCheck(metadata.pins.includes(apkPin), 'APK certificate does not match assetlinks');
  requireCheck(/\bjar verified\./i.test(String(aabSignature)), 'AAB signature could not be verified');
  requireCheck(!/unsigned entries/i.test(String(aabSignature)), 'AAB contains unsigned entries');
  requireCheck(aabPin === apkPin, 'AAB certificate does not match the verified APK');
  return { ...metadata, verifiedFingerprint: apkPin };
}

export async function assertLiveAssetlinks({ manifest, metadata, verifiedFingerprint, fetchImpl = fetch }) {
  requireCheck(manifest.host === '3bot-notes.vercel.app', 'Unexpected Android host');
  requireCheck(metadata.pins.includes(verifiedFingerprint), 'Verified APK fingerprint is absent from source assetlinks');
  const response = await fetchImpl('https://3bot-notes.vercel.app/.well-known/assetlinks.json', {
    redirect: 'error', signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' }
  });
  requireCheck(response.ok, `Unable to confirm live assetlinks (HTTP ${response.status})`);
  const live = releaseMetadata(manifest, await response.json());
  requireCheck(live.pins.includes(verifiedFingerprint), 'Verified APK fingerprint is absent from live assetlinks');
}

export async function assertNewReleaseTag({ repository, tag, token, fetchImpl = fetch }) {
  requireCheck(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository || ''), 'Invalid GitHub repository');
  requireCheck(/^v\d+\.\d+\.\d+$/.test(tag || ''), 'Invalid release tag');
  requireCheck(typeof token === 'string' && token.length > 0, 'Missing GitHub release token');
  for (const path of [`git/ref/tags/${tag}`, `releases/tags/${tag}`]) {
    const response = await fetchImpl(`https://api.github.com/repos/${repository}/${path}`, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' }
    });
    if (response.status === 200) throw new Error(`Android release/tag ${tag} already exists; refusing to overwrite its files`);
    requireCheck(response.status === 404, `Unable to confirm release/tag absence (HTTP ${response.status})`);
  }
  return tag;
}

function run(binary, args) {
  return execFileSync(binary, args, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', LANG: 'C' }, stdio: ['ignore', 'pipe', 'inherit'] });
}

async function main() {
  const manifest = JSON.parse(readFileSync('twa-manifest.json', 'utf8'));
  const metadata = releaseMetadata(manifest, JSON.parse(readFileSync('public/.well-known/assetlinks.json', 'utf8')));
  if (process.argv[2] === '--prepare-build-manifest') {
    // Bubblewrap reads appVersion, but the older source records appVersionName.
    // Normalize only this ephemeral build checkout; never change the repo here.
    writeFileSync('twa-manifest.json', JSON.stringify({ ...manifest, appVersion: metadata.appVersionName, appVersionName: metadata.appVersionName }) + '\n');
    return;
  }
  if (process.argv[2] === '--check-new-tag') {
    requireCheck(process.env.VERIFIED_RELEASE_TAG === metadata.tag, 'Verified release tag does not match source manifest');
    await assertLiveAssetlinks({ manifest, metadata, verifiedFingerprint: process.env.VERIFIED_FINGERPRINT });
    console.log(await assertNewReleaseTag({ repository: process.env.GITHUB_REPOSITORY, tag: metadata.tag, token: process.env.GH_TOKEN }));
    return;
  }
  requireCheck(process.env.ANDROID_BUILD_TOOLS && process.env.BUNDLETOOL_JAR, 'Missing Android verification tools');
  const sdk = process.env.ANDROID_BUILD_TOOLS;
  const apk = 'app-release-signed.apk';
  const aab = 'app-release-bundle.aab';
  const bundleValue = (xpath) => run('java', ['-jar', process.env.BUNDLETOOL_JAR, 'dump', 'manifest', `--bundle=${aab}`, `--xpath=${xpath}`]);
  const verified = verifyReleaseIdentity(metadata, {
    apkBadging: run(join(sdk, 'aapt'), ['dump', 'badging', apk]),
    apkSignerPem: run(join(sdk, 'apksigner'), ['verify', '--print-certs-pem', apk]),
    aabPackage: bundleValue('/manifest/@package'),
    aabVersionCode: bundleValue('/manifest/@android:versionCode'),
    aabVersionName: bundleValue('/manifest/@android:versionName'),
    aabCertificatePem: run('keytool', ['-printcert', '-rfc', '-jarfile', aab]),
    aabSignature: run('jarsigner', ['-verify', aab])
  });
  if (process.env.GITHUB_OUTPUT) {
    const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
    appendFileSync(process.env.GITHUB_OUTPUT, `release_tag=${verified.tag}\nfingerprint=${verified.verifiedFingerprint}\napk_sha256=${sha256(apk)}\naab_sha256=${sha256(aab)}\n`);
  }
  console.log(`Verified Android identity for ${metadata.packageId} (${metadata.tag}) against assetlinks`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
