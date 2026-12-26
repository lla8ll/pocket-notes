import test from 'node:test';
import assert from 'node:assert/strict';

test('android release workflow rejects implicit publishing and old tags', async () => {
  const { readFile } = await import('node:fs/promises');
  const workflow = await readFile(new URL('../.github/workflows/android-twa.yml', import.meta.url), 'utf8');
  assert.match(workflow, /workflow_dispatch:[\s\S]*?publish_release:[\s\S]*?default: false/);
  assert.doesNotMatch(workflow, /^\s+- \.github\/workflows\/android-twa\.yml\s*$/m);
  assert.match(workflow, /if:.*github\.event_name == 'workflow_dispatch'.*inputs\.publish_release.*github\.ref == 'refs\/heads\/main'.*needs\.build\.outputs\.release_tag != ''/);
  assert.match(workflow, /permissions:\n  contents: read/);
  assert.match(workflow, /publish:[\s\S]*?permissions:\n      contents: write/);
  assert.match(workflow, /if: env\.SIGNING == 'release'/);
  assert.match(workflow, /\[ -n "\$RELEASE_KEYSTORE_PASSWORD" \] && \[ -n "\$RELEASE_KEY_PASSWORD" \]/);
  assert.match(workflow, /python3 scripts\/gen-signing-keystore\.py/);
  assert.doesNotMatch(workflow, /KEYSTORE_BASE64/);
  assert.match(workflow, /sha256sum -c -/);
  assert.match(workflow, /--prepare-build-manifest/);
  assert.doesNotMatch(workflow, /tag_name: v1\.0\.0|action-gh-release/);
  assert.match(workflow, /node scripts\/verify-android-release\.mjs/);
  assert.match(workflow, /node scripts\/verify-android-release\.mjs --check-new-tag/);
  assert.match(workflow, /gh release create/);
  assert.match(workflow, /> SHA256SUMS/);
  assert.match(workflow, /sha256sum -c SHA256SUMS/);
  assert.match(workflow, /node scripts\/release-notes\.mjs "\$\{tag#v\}" > release-notes\.md/);
  assert.match(workflow, /gh release create "\$tag" app-release-signed\.apk app-release-bundle\.aab SHA256SUMS/);
  assert.match(workflow, /--notes-file release-notes\.md/);
});

test('android release identity verifies both signed artifacts against version and assetlinks', async () => {
  const { readFile } = await import('node:fs/promises');
  const { X509Certificate } = await import('node:crypto');
  const { releaseMetadata, verifyReleaseIdentity } = await import('../scripts/verify-android-release.mjs');
  const manifest = JSON.parse(await readFile(new URL('../twa-manifest.json', import.meta.url), 'utf8'));
  const assetlinks = JSON.parse(await readFile(new URL('../public/.well-known/assetlinks.json', import.meta.url), 'utf8'));
  const actualMeta = releaseMetadata(manifest, assetlinks);
  const pin = new X509Certificate(ANDROID_TEST_CERT_A).fingerprint256.replaceAll(':', '').toLowerCase();
  const syntheticLinks = assetlinks.map((entry) => ({ ...entry, target: { ...entry.target, sha256_cert_fingerprints: [pin] } }));
  const meta = releaseMetadata(manifest, syntheticLinks);
  const good = {
    apkBadging: `package: name='${meta.packageId}' versionCode='${meta.appVersionCode}' versionName='${meta.appVersionName}'`,
    apkSignerPem: `Signer (minSdkVersion=28):\n${ANDROID_TEST_CERT_A}`,
    aabPackage: `${meta.packageId}\n`, aabVersionCode: `${meta.appVersionCode}\n`, aabVersionName: `${meta.appVersionName}\n`,
    aabCertificatePem: `Signer #1:\n${ANDROID_TEST_CERT_A}`,
    aabSignature: 'jar verified.\nWarning: This jar has a self-signed certificate.'
  };
  assert.equal(verifyReleaseIdentity(meta, good).tag, `v${meta.appVersionName}`);
  assert.equal(verifyReleaseIdentity(meta, good).verifiedFingerprint, pin);
  assert.throws(() => verifyReleaseIdentity(actualMeta, good));
  for (const bad of [
    { apkBadging: good.apkBadging.replace(meta.packageId, 'com.invalid.app') },
    { apkBadging: good.apkBadging.replace(`versionCode='${meta.appVersionCode}'`, "versionCode='999'") },
    { apkBadging: good.apkBadging.replace(`versionName='${meta.appVersionName}'`, "versionName=''" ) },
    { apkSignerPem: ANDROID_TEST_CERT_B }, { apkSignerPem: '' },
    { apkSignerPem: `${good.apkSignerPem}\n${ANDROID_TEST_CERT_B}` },
    { aabPackage: 'com.invalid.app' }, { aabVersionCode: '999' }, { aabVersionName: '' },
    { aabCertificatePem: ANDROID_TEST_CERT_B },
    { aabSignature: 'jar is unsigned.' }, { aabSignature: 'jar verified.\nThis jar contains unsigned entries.' }
  ]) assert.throws(() => verifyReleaseIdentity(meta, { ...good, ...bad }));
  assert.equal(releaseMetadata({ ...manifest, appVersion: manifest.appVersionName }, assetlinks).appVersionName, manifest.appVersionName);
  const { appVersionName: _, ...legacy } = manifest;
  assert.equal(releaseMetadata({ ...legacy, appVersion: manifest.appVersionName }, assetlinks).appVersionName, manifest.appVersionName);
  assert.throws(() => releaseMetadata({ ...manifest, appVersion: '9.9.9' }, assetlinks));
  assert.throws(() => releaseMetadata({ ...manifest, appVersionName: `${manifest.appVersionName}-debug` }, assetlinks));
  assert.throws(() => releaseMetadata({ ...manifest, packageId: 'com.invalid.app' }, assetlinks));
  assert.throws(() => releaseMetadata(manifest, assetlinks.map((entry) => ({ ...entry, relation: [] }))));
  assert.throws(() => releaseMetadata(manifest, assetlinks.map((entry) => ({ ...entry, relation: 'delegate_permission/common.handle_all_urls' }))));
  assert.throws(() => releaseMetadata(manifest, assetlinks.map((entry) => ({ ...entry, target: { ...entry.target, sha256_cert_fingerprints: pin } }))));
  assert.throws(() => releaseMetadata({ ...manifest, packageId: 'com.invalid.app' }, assetlinks.map((entry) => ({ ...entry, target: { ...entry.target, package_name: 'com.invalid.app' } }))));

});


test('android publishing verifies new tag and release absence and fails closed on API errors', async () => {
  const { assertNewReleaseTag } = await import('../scripts/verify-android-release.mjs');
  const base = { repository: 'owner/repo', tag: 'v1.2.3', token: 'synthetic-test-token' };
  const calls = [];
  const absent = async (url, options) => { calls.push({ url, options }); return { status: 404 }; };
  assert.equal(await assertNewReleaseTag({ ...base, fetchImpl: absent }), base.tag);
  assert.deepEqual(calls.map(({ url }) => url), ['https://api.github.com/repos/owner/repo/git/ref/tags/v1.2.3', 'https://api.github.com/repos/owner/repo/releases/tags/v1.2.3']);
  for (const { options } of calls) assert.equal(options.redirect, 'error');
  for (const statuses of [[200], [404, 200], [401], [403], [500], [404, 503]]) {
    await assert.rejects(assertNewReleaseTag({ ...base, fetchImpl: async () => ({ status: statuses.shift() }) }));
  }
  await assert.rejects(assertNewReleaseTag({ ...base, token: '', fetchImpl: absent }));
});


test('release version is unified across package, TWA manifest and changelog', async () => {
  const { readFile } = await import('node:fs/promises');
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const manifest = JSON.parse(await readFile(new URL('../twa-manifest.json', import.meta.url), 'utf8'));
  const changelog = await readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(manifest.appVersionName, pkg.version);
  assert.ok(Number.isSafeInteger(manifest.appVersionCode) && manifest.appVersionCode > 1);
  assert.match(changelog, new RegExp(`^## \\[${pkg.version.replaceAll('.', '\\.')}\\]`, 'm'));
});

test('release notes come from the changelog section and fail closed', async () => {
  const { readFile } = await import('node:fs/promises');
  const { buildReleaseNotes, extractChangelogSection } = await import('../scripts/release-notes.mjs');
  const changelog = await readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const notes = buildReleaseNotes(changelog, pkg.version);
  assert.match(notes, new RegExp(`# 3bot-notes — الإصدار ${pkg.version.replaceAll('.', '\\.')}`));
  assert.ok(notes.includes(extractChangelogSection(changelog, pkg.version)));
  assert.match(notes, /SHA256SUMS/);
  assert.match(notes, /com\.threebot\.pocketnotes/);
  assert.throws(() => buildReleaseNotes(changelog, '9.9.9'));
  assert.throws(() => buildReleaseNotes(changelog, 'v1.1.0'));
  assert.throws(() => extractChangelogSection('## [1.2.3]\n\n## [1.2.2]\n- x\n', '1.2.3'));
});

// Self-signed synthetic public certificates; no production key material.
const ANDROID_TEST_CERT_A = `-----BEGIN CERTIFICATE-----
MIIDJzCCAg+gAwIBAgIUVU2+Sx1EXxFIdUNmFsdD1HsCp0wwDQYJKoZIhvcNAQEL
BQAwIzEhMB8GA1UEAwwYc3ludGhldGljLXJlbGVhc2UtdGVzdC1BMB4XDTI2MTIy
NDE5MDcyOFoXDTM2MTIyMTE5MDcyOFowIzEhMB8GA1UEAwwYc3ludGhldGljLXJl
bGVhc2UtdGVzdC1BMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuAp4
Eftm1YEOwmqQFhRFhjMbfBom5DZEX47LXBiuGsD8V+g3ESfQkAphsMXo3ao6xcMY
3jmfFTCfKnLrsB3baYMebLD9nMRF0RNl0+a99wUFDGHdpcosQqfm6lqhPfsEBrSO
8wXzzKhqqq4t3oSLljDwUGjKhouhcYOpCc0gd6sLsfjlzNi9uiXfMQRNar7y8bml
5MQsNtRbxRTKPnsvgHargkZNkCSRvSnVJBV2XqEneqXSfb/4R8e6PwxmwGeTfTal
/Y8ggGfeEh83NARvrbmIyas2/9FpKqDOMbKsc67egfPp5tVyKxDxQ6PKkuQROkGr
rub+b/smnNFGvDTtLwIDAQABo1MwUTAdBgNVHQ4EFgQUCX2ORJlWEIj0zB/ITa2q
RfyOCj0wHwYDVR0jBBgwFoAUCX2ORJlWEIj0zB/ITa2qRfyOCj0wDwYDVR0TAQH/
BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEAo/WhEwtY0GBKieqm2QaeLPpepflM
AuwldnRHC4wH5Vr5ybKyVzjqDusE1V+zk7bCuSPJ6EjFpnjf6F47zKoXcYrCJD9U
UuzzAFHG0f9bSiy0VV91PHa4UK1V31XDS3qelmFDVMxTzG0/J7IqUj3d6BZwd0I8
21nS6XP34OqrqH2ME3wC0PE6EJzSd29ZO/Eznc4e1hQrHFBn4tfKkhtkyOSnBvrg
R4B28CfSwMmKLrOTMHfmVNrmJnwcr2UshGxRV0R0tFRwgCdhRBNbwFaJvYoo1RuU
eaNMSxxif5oOZbpSeJYLYn4kxwWkn6ytznYWqyWAMobVSJgiKhwgOyW+7g==
-----END CERTIFICATE-----
`;
const ANDROID_TEST_CERT_B = `-----BEGIN CERTIFICATE-----
MIIDJzCCAg+gAwIBAgIUc49y2URWaj5KDPo1oW86TbCLf2EwDQYJKoZIhvcNAQEL
BQAwIzEhMB8GA1UEAwwYc3ludGhldGljLXJlbGVhc2UtdGVzdC1CMB4XDTI2MTIy
NDE5MDcyOFoXDTM2MTIyMTE5MDcyOFowIzEhMB8GA1UEAwwYc3ludGhldGljLXJl
bGVhc2UtdGVzdC1CMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuBZ6
5/5wXAr8ofWutimwlmtXZueJ+Re14Qtca6AodwpDxgslmGcHH2zmdzKiYnXYjxU8
WBgaoERTCESixFyxFtl6QyLEFeNedc+MVQH6MICRLOi1J+p3E87KFXJGtXkbyQCT
cgVQStmsHLTFBCTPOBQLvNnIlZJpxf8MMqd0YRVj+wcGoaNHPpU/SL0ud09tbfpd
fKB8wBjYXVN4net/vcszhtHzg+IdCJhqDBH/3stf9ZdAijGl/03GYCBaA63VBnfn
9Xlmkesf2b9k9i6jkqc0UBus9NznohOYtuQzhjaoyeqfgDS13jNYh68T99t70g91
FrQBIY0enOJ+9uquTwIDAQABo1MwUTAdBgNVHQ4EFgQUEl3TH7o0MZeUDPNZEshu
wba44w8wHwYDVR0jBBgwFoAUEl3TH7o0MZeUDPNZEshuwba44w8wDwYDVR0TAQH/
BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEAAxJR1PEdgaX0l8pIVmoe0Lviz44o
FN2cWLtRHxLzHWtgPdG557uXtLrFQOMS4Oc3f/fF+yzHEzxEJkx8L1qAcFISpZjD
8Lpcq+fd5ivydQv9M2uebJRbNRgLh9MVmKL1x6tDNqwatwZBhhiYdWTI3lAwkH5K
f1JUsDd8TwLeHLN3/57ahG671j++sHpKKamNofCBR4WPXbRpSan88SkVHDxF4gQy
UwO3cRzGAy48RC+bLCKpj89TyQkYEwX9rhj58M5oWpjHF0xG2Z+kh5k1KUHtLPjr
PTO61xfJR1SahmzP2rSiOeSGidFDIQPLTq5tH4RNpK2gaCixO+U2rajzPA==
-----END CERTIFICATE-----
`;

test('android release reads PEM fingerprints independent of apksigner label formatting', async () => {
  const { X509Certificate } = await import('node:crypto');
  const { singleCertificateFingerprint } = await import('../scripts/verify-android-release.mjs');
  const expected = new X509Certificate(ANDROID_TEST_CERT_A).fingerprint256.replaceAll(':', '').toLowerCase();
  assert.equal(singleCertificateFingerprint(`Signer (minSdkVersion=28):\n${ANDROID_TEST_CERT_A}`), expected);
  assert.equal(singleCertificateFingerprint(`Signer #1:\n${ANDROID_TEST_CERT_A}\nSigner (different scheme):\n${ANDROID_TEST_CERT_A}`), expected);
  for (const input of ['', 'Signer #1 certificate SHA-256 digest: ' + expected,
    '-----BEGIN CERTIFICATE-----\nnot-a-certificate\n-----END CERTIFICATE-----',
    ANDROID_TEST_CERT_A + '-----BEGIN CERTIFICATE-----',
    ANDROID_TEST_CERT_A + ANDROID_TEST_CERT_B]) assert.throws(() => singleCertificateFingerprint(input));
});

test('android publisher rechecks the real public assetlinks before a new tag', async () => {
  const { readFile } = await import('node:fs/promises');
  const { releaseMetadata, assertLiveAssetlinks } = await import('../scripts/verify-android-release.mjs');
  const manifest = JSON.parse(await readFile(new URL('../twa-manifest.json', import.meta.url), 'utf8'));
  const assetlinks = JSON.parse(await readFile(new URL('../public/.well-known/assetlinks.json', import.meta.url), 'utf8'));
  const metadata = releaseMetadata(manifest, assetlinks);
  const good = { manifest, metadata, verifiedFingerprint: metadata.pins[0] };
  await assertLiveAssetlinks({ ...good, fetchImpl: async (url, options) => {
    assert.equal(url, 'https://3bot-notes.vercel.app/.well-known/assetlinks.json');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, undefined);
    return { ok: true, status: 200, json: async () => assetlinks };
  } });
  await assert.rejects(assertLiveAssetlinks({ ...good, fetchImpl: async () => ({ ok: false, status: 503 }) }));
  await assert.rejects(assertLiveAssetlinks({ ...good, fetchImpl: async () => ({ ok: true, status: 200, json: async () => [] }) }));
  await assert.rejects(assertLiveAssetlinks({ ...good, verifiedFingerprint: '0'.repeat(64) }));
});

test('rebrand canonical identity uses new public URLs while preserving existing users and Android origin', async () => {
  const { readFile } = await import('node:fs/promises');
  const { createHash } = await import('node:crypto');
  const root = new URL('../', import.meta.url);
  const read = path => readFile(new URL(path, root), 'utf8');
  const pkg = JSON.parse(await read('package.json'));
  const manifest = JSON.parse(await read('public/manifest-v2.webmanifest'));
  const twa = JSON.parse(await read('twa-manifest.json'));
  assert.equal(pkg.name, '3bot-notes');
  assert.equal(pkg.homepage, 'https://3bot-notes.vercel.app');
  assert.equal(manifest.name, '3bot-notes');
  assert.equal(manifest.short_name, '3bot-notes');
  assert.equal(twa.name, '3bot-notes');
  assert.equal(twa.launcherName, '3bot-notes');
  // Package identity and signing alias keep install-over upgrades working;
  // the Android host is the current 3bot-notes address.
  assert.equal(twa.host, '3bot-notes.vercel.app');
  assert.equal(twa.fullScopeUrl, 'https://3bot-notes.vercel.app/');
  assert.equal(twa.packageId, 'com.threebot.pocketnotes');
  assert.equal(twa.signingKey.alias, 'pocketnotes');
  assert.match(await read('src/utils/notes.ts'), /STORAGE_KEY = 'classic-pocket-notes:v1'/);
  assert.match(await read('scripts/gen-signing-keystore.py'), /pocket-notes-rsa-/);
  assert.match(await read('scripts/gen-signing-keystore.py'), /NameOID.COMMON_NAME, "Pocket Notes"/);
  assert.ok(JSON.parse(await read('public/.well-known/assetlinks.json'))[0].target.sha256_cert_fingerprints.includes('E2:22:FD:71:CB:0E:BD:8E:B0:B7:94:C7:1E:14:0B:CD:11:92:C9:1A:56:3E:27:05:52:F6:BF:F6:4B:FC:32:42'));
  assert.match(await read('index.html'), /rel="canonical" href="https:\/\/3bot-notes\.vercel\.app\/"/);
  assert.match(await read('public/privacy.html'), /https:\/\/github\.com\/lla8ll\/3bot-notes\/issues/);
  assert.doesNotMatch(await read('src/components/Transfer.tsx'), /pkt-notes\.vercel\.app/);
  assert.equal(createHash('sha256').update(await readFile(new URL('assets/branding/pocket-notes-original.png', root))).digest('hex'), 'ce831f34a8f754798027b438df03cc48e1ba4b33962b27bc44354dcc77e2731c');
});
