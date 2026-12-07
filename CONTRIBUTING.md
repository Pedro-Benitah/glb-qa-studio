# Contributing

Issues and pull requests are welcome.

```bash
npm ci
npm run check                         # ESLint, Ruff and the unit tests
BLENDER_PATH=/path/to/blender npm test   # plus the Blender integration tests
```

Requirements: Node 22+, Blender 5.x for the integration tests, Python's [Ruff](https://docs.astral.sh/ruff/)
for linting the Blender scripts (`pip install ruff`).

## Adding an audit check

1. Add the check to `blender/audit_glb.py` and write the finding into the mesh's `warnings`.
2. Add a fixture that shows the defect to `blender/make_fixtures.py`, and keep the `clean` fixture free of it.
3. Assert both in `test/blender.test.mjs`: the new fixture is flagged and `clean` stays OK.

Commits follow [Conventional Commits](https://www.conventionalcommits.org/).
