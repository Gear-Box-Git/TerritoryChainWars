import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';

const LANGUAGE = 1033; // English (United States), the only one in node.exe
const UNICODE = 1200;

/** Gives node.exe the game's icon and name, and drops the signature that this breaks. */
export function brandExecutable(program, icon, version) {
  const exe = NtExecutable.from(program, { ignoreCert: true });
  const resources = NtExecutableResource.from(exe);

  const icons = Data.IconFile.from(icon).icons.map((item) => item.data);
  const groups = Resource.IconGroupEntry.fromEntries(resources.entries);
  for (const group of groups.length ? groups : [{ id: 1, lang: LANGUAGE }]) {
    Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons);
  }

  for (const old of Resource.VersionInfo.fromEntries(resources.entries)) {
    resources.removeResourceEntry(16, 1, old.lang);
  }
  const info = Resource.VersionInfo.createEmpty();
  const [major, minor, patch] = version.split('.').map((part) => parseInt(part, 10) || 0);
  info.lang = LANGUAGE;
  info.setFileVersion(major, minor, patch, 0, LANGUAGE);
  info.setProductVersion(major, minor, patch, 0, LANGUAGE);
  info.setStringValues({ lang: LANGUAGE, codepage: UNICODE }, {
    ProductName: 'Territory Chain Wars',
    FileDescription: 'Territory Chain Wars',
    CompanyName: 'Territory Chain Wars',
    InternalName: 'TerritoryChainWars',
    OriginalFilename: 'TerritoryChainWars.exe',
    LegalCopyright: 'MIT License. Contains Node.js, copyright Node.js contributors.',
    FileVersion: version,
    ProductVersion: version,
  });
  info.outputToResourceEntries(resources.entries);

  // Without shrinking, the smaller section keeps its old size in the file, which then
  // reaches into the next section's addresses and confuses postject.
  resources.outputResource(exe, false, true);
  return Buffer.from(exe.generate());
}
