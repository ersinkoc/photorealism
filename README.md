# Photorealism

A still life you can relight. Oranges, coloured drinks and a vase of dying tulips, path traced live in the browser with three.js r188 and WebGPU.

**[photorealism.oxog.dev](https://photorealism.oxog.dev)**

![Afternoon light from the right: oranges, four glasses, a linen cloth and wilting tulips](docs/ikindi.jpg)

Move the sun and the whole picture is recomputed: shadows, reflections, the colour of the sky, light bounced off the table, and the coloured patches the drinks throw on the cloth. No lighting is baked. All the geometry is generated in code when the page loads; only the table's oak and the plaster wall use scanned textures.

| Morning | Sunset |
| --- | --- |
| ![Low morning sun from the left](docs/sabah.jpg) | ![Red light just above the horizon](docs/gunbatimi.jpg) |
| **Backlight** | **Overcast** |
| ![Sun behind the table, shadows towards the camera](docs/ters.jpg) | ![Soft light without shadows](docs/bulutlu.jpg) |

The flowers age on a slider, from just bought to spent:

| Fresh | Spent |
| --- | --- |
| ![Tulips in full colour](docs/taze.jpg) | ![Dry, curled tulips and fallen petals](docs/solmus.jpg) |

## Controls

The interface is in Turkish.

| Control | What it does |
| --- | --- |
| Sun dial | Drag the sun across the sky. The rim is the horizon, the centre is overhead |
| Güneş şiddeti | Sun strength, 0 to 300% |
| Bulut | Cloud cover. Widens the sun's disc, so shadows soften |
| Çiçekler | Age of the bouquet |
| Pozlama, Diyafram | Exposure and f-number |
| Hızlı, Foto, Baskı | 96, 256 or 2048 samples per pixel |
| Drag, double-click, `H` | Orbit, focus on a point, hide the panel |

Settings can also go in the URL: `?azimuth=168&elevation=38&decay=0.8&samples=256&ui=0`.

## Requirements

A browser with WebGPU and a dedicated graphics card. A finished still is shown while the scene loads. A small denoised draft appears first, then a denoised picture at full resolution after 48 samples, which stays until the full render is done. Above about 2.6 megapixels the full render is scaled up, except at the Baskı setting. How long that takes depends on the GPU and the window size.

## How it works

- **Light transport:** [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer) on WebGPU compute. Indirect light is not clamped, because clamping removes the caustics.
- **Sun and sky:** a single scattering atmosphere model gives the sky and the colour of the sunlight at each elevation. The sun is a disc with a real angular size, which is what gives shadows their soft edge. The disc is about three times wider than the real one so the caustics converge in reasonable time. (`lib/sky.ts`)
- **Drinks:** glass and liquid are closed solids that overlap slightly, so light refracts as it would at a real glass to liquid boundary. The orange juice scatters light inside its volume. (`lib/geometry/glass.ts`)
- **Oranges:** the pores are displaced geometry, about 195,000 vertices per fruit. (`lib/geometry/orange.ts`)
- **Tulips:** stems are grown step by step against gravity, and petals curl, shrink, brown and drop with age. (`lib/geometry/tulips.ts`)
- **Wood and plaster:** CC0 scans from [Poly Haven](https://polyhaven.com). Each board is cut from its own strip of the oak. (`public/textures`)
- **Linen:** an uneven plain weave, generated in web workers. (`lib/textures.ts`)
- **Loading:** meshes and their ray tracing trees are built together in a pool of web workers. (`lib/geometry/pool.ts`)
- **Finishing:** Open Image Denoise through [oidn-webgpu](https://github.com/pissang/oidn-webgpu), then AgX with a film curve. (`lib/film.ts`)

## Development

```sh
npm install
npm run dev
npm run build   # static site in out/
```

A push to `main` deploys to GitHub Pages.

## License

MIT. The denoiser weights in `public/oidn` come from Intel Open Image Denoise and are under Apache 2.0. The scanned textures in `public/textures` are CC0.
