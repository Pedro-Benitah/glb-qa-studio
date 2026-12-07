# GLB QA report

Blender 5.2.5 · 2026-12-07 · views at azimuth 30, -35°

**4 models**, 2 with audit warnings, 0 failed renders.

![contact sheet](../img/sheet.jpg)

| Model | Verdict | Meshes | Triangles | Audit | Renders | Time |
|---|---|---:|---:|---|---|---:|
| egg-robo | OK | 13 | 840 | OK | OK / OK | 48.5s |
| nave-foguete-atompunk | WARN | 18 | 1880 | WARN | OK / OK | 48.3s |
| pessoa-f-astronauta | WARN | 85 | 6680 | WARN | OK / OK | 49.5s |
| tec-console-futurista | OK | 27 | 1252 | OK | OK / OK | 48.6s |

## Findings

- **nave-foguete-atompunk** · mesh `Casco`: open mesh (24 non-manifold edges)
- **nave-foguete-atompunk** · mesh `Contorno`: open mesh (24 non-manifold edges)
- **nave-foguete-atompunk** · mesh `Ogiva`: open mesh (24 non-manifold edges)
- **nave-foguete-atompunk** · mesh `Contorno.001`: open mesh (24 non-manifold edges)
- **nave-foguete-atompunk** · mesh `Bocal`: open mesh (20 non-manifold edges)
- **nave-foguete-atompunk** · mesh `Contorno.002`: open mesh (20 non-manifold edges)
- **pessoa-f-astronauta** · mesh `Capacete`: open mesh (14 non-manifold edges)
