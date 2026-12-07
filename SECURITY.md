# Security policy

glb-qa-studio opens the files you point it at in Blender and writes renders and reports to the folder you
choose. Blender runs with `--factory-startup`, so no user add-ons or startup scripts are loaded. Even so,
**only audit files you trust**: importers parse complex binary formats, and a malicious file could exploit
a bug in Blender itself.

The tools make no network requests. The CI workflow downloads Blender from download.blender.org and
verifies the published SHA-256 before using it.

Please report vulnerabilities privately through
[GitHub security advisories](https://github.com/Pedro-Benitah/glb-qa-studio/security/advisories/new).
