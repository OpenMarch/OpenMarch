# Automatic quality under load

hs-night, 2x, camera orbiting; load phases (s:iterations) 60:3000, 170:0.

```text
0.0 s  [bench] GPU load 3000 iterations per pixel for 60 s
1.6 s  3D View: below 15 fps for 1.5 s; Medium 100% -> Medium 75%.
3.3 s  3D View: below 15 fps for 1.5 s; Medium 75% -> Low 100% (no sun shadows).
5.0 s  3D View: below 15 fps for 1.5 s; Low 100% -> Low 75% (no sun shadows).
8.1 s  3D View: below 30 fps for 3 s; Low 75% -> Low 50% (no sun shadows).
60.4 s  [bench] GPU load 0 iterations per pixel for 170 s
128.4 s  3D View: above 55 fps for 20 s; Low 50% -> Low 75% (no sun shadows).
148.8 s  3D View: above 55 fps for 20 s; Low 75% -> Low 100% (no sun shadows).
169.1 s  3D View: above 55 fps for 20 s; Low 100% -> Medium 75%.
189.3 s  3D View: above 55 fps for 20 s; Medium 75% -> Medium 100%.
209.6 s  3D View: above 55 fps for 20 s; Medium 100% -> High 75%.
229.9 s  3D View: above 55 fps for 20 s; High 75% -> High 100%.
```

| t s | Tier   | Scale | Canvas px wide | Learned                       |
| --: | ------ | ----: | -------------: | ----------------------------- |
|   1 | medium |     1 |           2880 |                               |
|   2 | medium |  0.75 |           2160 |                               |
|   3 | medium |  0.75 |           2160 |                               |
|   4 | low    |     1 |           1920 |                               |
|   5 | low    |  0.75 |           1440 |                               |
|   6 | low    |  0.75 |           1440 |                               |
|   7 | low    |  0.75 |           1440 |                               |
|   8 | low    |   0.5 |            960 |                               |
|   9 | low    |   0.5 |            960 |                               |
|  10 | low    |   0.5 |            960 |                               |
|  11 | low    |   0.5 |            960 |                               |
|  12 | low    |   0.5 |            960 |                               |
|  13 | low    |   0.5 |            960 |                               |
|  14 | low    |   0.5 |            960 |                               |
|  15 | low    |   0.5 |            960 |                               |
|  16 | low    |   0.5 |            960 |                               |
|  17 | low    |   0.5 |            960 |                               |
|  18 | low    |   0.5 |            960 |                               |
|  19 | low    |   0.5 |            960 |                               |
|  20 | low    |   0.5 |            960 |                               |
|  21 | low    |   0.5 |            960 |                               |
|  22 | low    |   0.5 |            960 |                               |
|  23 | low    |   0.5 |            960 |                               |
|  24 | low    |   0.5 |            960 |                               |
|  25 | low    |   0.5 |            960 |                               |
|  26 | low    |   0.5 |            960 |                               |
|  27 | low    |   0.5 |            960 |                               |
|  28 | low    |   0.5 |            960 |                               |
|  29 | low    |   0.5 |            960 |                               |
|  30 | low    |   0.5 |            960 |                               |
|  31 | low    |   0.5 |            960 |                               |
|  32 | low    |   0.5 |            960 |                               |
|  33 | low    |   0.5 |            960 |                               |
|  34 | low    |   0.5 |            960 |                               |
|  35 | low    |   0.5 |            960 |                               |
|  36 | low    |   0.5 |            960 |                               |
|  37 | low    |   0.5 |            960 |                               |
|  38 | low    |   0.5 |            960 |                               |
|  39 | low    |   0.5 |            960 |                               |
|  40 | low    |   0.5 |            960 |                               |
|  41 | low    |   0.5 |            960 |                               |
|  42 | low    |   0.5 |            960 |                               |
|  43 | low    |   0.5 |            960 |                               |
|  44 | low    |   0.5 |            960 |                               |
|  45 | low    |   0.5 |            960 |                               |
|  46 | low    |   0.5 |            960 |                               |
|  47 | low    |   0.5 |            960 |                               |
|  48 | low    |   0.5 |            960 |                               |
|  49 | low    |   0.5 |            960 |                               |
|  50 | low    |   0.5 |            960 |                               |
|  51 | low    |   0.5 |            960 |                               |
|  52 | low    |   0.5 |            960 |                               |
|  53 | low    |   0.5 |            960 |                               |
|  54 | low    |   0.5 |            960 |                               |
|  55 | low    |   0.5 |            960 |                               |
|  56 | low    |   0.5 |            960 |                               |
|  57 | low    |   0.5 |            960 |                               |
|  58 | low    |   0.5 |            960 |                               |
|  59 | low    |   0.5 |            960 |                               |
|  60 | low    |   0.5 |            960 |                               |
|  61 | low    |   0.5 |            960 |                               |
|  62 | low    |   0.5 |            960 |                               |
|  63 | low    |   0.5 |            960 |                               |
|  64 | low    |   0.5 |            960 |                               |
|  65 | low    |   0.5 |            960 |                               |
|  66 | low    |   0.5 |            960 |                               |
|  67 | low    |   0.5 |            960 |                               |
|  68 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  69 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  70 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  71 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  72 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  73 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  74 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  75 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  76 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  77 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  78 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  79 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  80 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  81 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  82 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  83 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  84 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  85 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  86 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  87 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  88 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  89 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  90 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  92 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  93 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  94 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  95 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  96 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  97 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  98 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
|  99 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 100 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 101 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 102 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 103 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 104 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 105 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 106 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 107 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 108 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 109 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 110 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 111 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 112 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 113 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 114 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 115 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 116 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 117 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 118 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 119 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 120 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 121 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 122 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 123 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 124 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 125 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 126 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 127 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 128 | low    |   0.5 |            960 | {"v":1,"rung":6,"tier":"low"} |
| 129 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 130 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 131 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 132 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 133 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 134 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 135 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 136 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 137 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 138 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 139 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 140 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 141 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 142 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 143 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 144 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 145 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 146 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 147 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 148 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 149 | low    |  0.75 |           1440 | {"v":1,"rung":6,"tier":"low"} |
| 150 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 151 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 152 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 153 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 154 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 155 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 156 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 157 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 158 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 159 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 160 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 161 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 162 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 163 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 164 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 165 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 166 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 167 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 168 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 169 | low    |     1 |           1920 | {"v":1,"rung":6,"tier":"low"} |
| 170 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 171 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 172 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 173 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 174 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 175 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 176 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 177 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 178 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 179 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 180 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 181 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 182 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 183 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 184 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 185 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 186 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 187 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 188 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 189 | medium |  0.75 |           2160 | {"v":1,"rung":6,"tier":"low"} |
| 190 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 191 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 192 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 193 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 194 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 195 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 196 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 197 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 198 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 199 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 200 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 201 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 202 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 203 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 204 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 205 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 206 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 207 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 208 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 209 | medium |     1 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 210 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 211 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 212 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 213 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 214 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 215 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 216 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 217 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 218 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 219 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 220 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 221 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 222 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 223 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 224 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 225 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 226 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 227 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 228 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 229 | high   |  0.75 |           2880 | {"v":1,"rung":6,"tier":"low"} |
| 230 | high   |     1 |           3840 | {"v":1,"rung":6,"tier":"low"} |
| 231 | high   |     1 |           3840 | {"v":1,"rung":6,"tier":"low"} |
