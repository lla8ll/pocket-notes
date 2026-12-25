import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Extract the "## [x.y.z]" section for a version from CHANGELOG.md.
// Fails closed: a release without a changelog section must not publish
// with empty or invented notes.
export function extractChangelogSection(changelog, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
    throw new Error(`Invalid release version: ${version}`);
  }
  const heading = new RegExp(`^## \\[${version.replaceAll('.', '\\.')}\\][^\\n]*$`, 'm');
  const match = heading.exec(String(changelog));
  if (!match) throw new Error(`CHANGELOG.md has no section for ${version}`);
  const rest = String(changelog).slice(match.index + match[0].length);
  const next = rest.search(/^## \[/m);
  const section = (next === -1 ? rest : rest.slice(0, next)).trim();
  if (!section) throw new Error(`CHANGELOG.md section for ${version} is empty`);
  return section;
}

export function buildReleaseNotes(changelog, version) {
  const section = extractChangelogSection(changelog, version);
  return `# Pocket Notes — الإصدار ${version}

${section}

---

## التحقق والتثبيت

- \`app-release-signed.apk\` للتثبيت المباشر على أندرويد، و\`app-release-bundle.aab\` حزمة التطبيق.
- بنفس الحزمة \`com.threebot.pocketnotes\` ومفتاح توقيع الإصدار الثابت، فيُثبَّت تحديثًا فوق الإصدار السابق.
- تحقق من سلامة الملفين بملف \`SHA256SUMS\` المرفق: \`sha256sum -c SHA256SUMS\`
- تُحقق قبل النشر من هوية APK وAAB وإصدارهما وتوقيعهما وبصمة \`assetlinks\` على الموقع الحي.
- الموقع: https://pkt-notes.vercel.app
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
    process.stdout.write(buildReleaseNotes(changelog, process.argv[2]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
