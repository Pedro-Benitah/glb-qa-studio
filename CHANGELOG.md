# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-06

First public release.

### Added
- `glbqa` CLI with `run`, `audit`, `render`, `check`, `sheet` and `doctor`.
- Blender scripts: GLB audit (open meshes, inverted normals, degenerate faces, loose vertices, negative
  scale, data textures in sRGB, possibly floating parts, outline hull awareness) and a studio Cycles render
  with framing, glass and inverted-hull outline handling.
- Render checker with a dependency-free PNG decoder.
- Contact sheets and A/B comparisons through headless Chrome.
- JSON and Markdown reports; `--fail-on warnings` for CI gating.
- Test suite with generated defect fixtures and real-Blender integration tests; CI with a checksum-verified
  Blender download.

[0.1.0]: https://github.com/Pedro-Benitah/glb-qa-studio/releases/tag/v0.1.0
