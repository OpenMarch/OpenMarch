# Model import fixtures

<!-- cspell:words Khronos Wayfair Mackey Odendahl mktemp pathlib urlretrieve -->

Real-world glTF files from the Khronos
[glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets) repository, at commit
`8f492390ddc7a2ae221a1369ef560589cf8c70fb`, unchanged:

| File                        | Source                                     | License                                                                                                    |
| --------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `SheenChair.glb`            | `Models/SheenChair/glTF-Binary`            | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), © 2020 Wayfair, LLC; Eric Chadwick          |
| `TextureCoordinateTest.glb` | `Models/TextureCoordinateTest/glTF-Binary` | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), © 2017 Analytical Graphics, Inc.; Ed Mackey |
| `Box.gltf`, `Box.bin`       | `Models/Box/glTF-Draco`                    | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), © 2017 Cesium                                   |

`TextureCoordinateTest.glb`'s own `asset.copyright` says CC BY 4.0, though the repository lists
it as CC0; the tests use that text to check the credits prefill.

The other cases (centimeters, Z-up, an off-center pivot, too many triangles, oversized and 8K+
textures, external URIs, invalid files, PNG with alpha, KTX2, and a `.gltf` with separate files)
are made from these files when the tests run, in `fixtures.ts`, so they carry the same licenses.

## Distant car regression

The optional `distantCarMeasurement.test.ts` run uses CarConcept from the pinned
revision's `glTF` directory and ToyCar from `glTF-Binary`. The files stay outside
the repository.

- [CarConcept](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/8f492390ddc7a2ae221a1369ef560589cf8c70fb/Models/CarConcept/README.md)
  is CC BY 4.0, © 2024 Darmstadt Graphics Group GmbH. Eric Chadwick created the
  model and textures. See the source for the Khronos marks.
- [ToyCar](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/8f492390ddc7a2ae221a1369ef560589cf8c70fb/Models/ToyCar/README.md)
  is CC0 1.0. Guido Odendahl created the initial model and Eric Chadwick
  authored the extensions and scene composition.

From the repository root, download the fixtures and run the measurement.

```sh
export MODEL_IMPORT_CAR_FIXTURES="$(mktemp -d)"
python3 - <<'PY'
import json
import os
from pathlib import Path
from urllib.request import urlretrieve

base = (
    "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/"
    "8f492390ddc7a2ae221a1369ef560589cf8c70fb/Models/"
)
out = Path(os.environ["MODEL_IMPORT_CAR_FIXTURES"])
out.mkdir(parents=True, exist_ok=True)
car = out / "CarConcept.gltf"
urlretrieve(base + "CarConcept/glTF/" + car.name, car)
model = json.loads(car.read_text())
for uri in {entry["uri"] for entry in model["buffers"] + model["images"]}:
    urlretrieve(base + "CarConcept/glTF/" + uri, out / uri)
urlretrieve(base + "ToyCar/glTF-Binary/ToyCar.glb", out / "ToyCar.glb")
PY
pnpm --dir apps/desktop exec vitest run \
    src/showAssets/modelImport/__test__/distantCarMeasurement.test.ts
```

The test imports at Detailed and measures the serialized copies. The output
directory also gets the near and far thumbnails and a JSON summary for each
model. The test compares alpha masks from eight yaw angles at the thumbnail's
25° pitch. Distant views use the near model's framing. The overlap is the sum
of per-pixel minimum alpha divided by the sum of maximum alpha. It also records
the fraction of near coverage missing from the far view.

The Node fixture codec generates placeholder textures. The test checks the
serialized primitive, material and texture sampler layouts against the Light
copy, less its occlusion texture, which the far copy goes without. Rendered texture fidelity and GPU frame time are outside this measurement.

At baseline `3d13d7a1b`, the far copies had 17,961 triangles for CarConcept and
7,490 for ToyCar. The weighted permissive simplifier reduced them to 2,246 and
1,897, respectively. Worst-view silhouette overlap went from 95.37% to 95.07%
for CarConcept and from 93.45% to 98.45% for ToyCar. Keeping texture seams more
than a quarter of the texture apart, cutting torn shading seams again and
dropping occlusion (#1473) left 2,290 and 1,898 triangles, with worst-view
overlap 95.35% and 97.32%. The Detailed GLBs had the
same SHA-256 digests before and after. A trial with the sloppy simplifier
reduced the scaffold's poles to eight triangles each, below their floor of 12.
