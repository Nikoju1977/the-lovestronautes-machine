# THELOVESTRONAUTES — Native Psy Studio

A separate native audio route, not a rewrite of the browser synthesizers.

## Windows / Linux / macOS
1. Download the matching [official Phosphene 1.6.0 package](https://github.com/reneweller-coding/Phosphene/releases/tag/v1.6.0). Extract/install it and keep the three model/wavetable files beside the renderer.
2. Install Python 3.10+ and use this branch. Start:
   `python native-psy-server.py --renderer "/path/to/phos_render" --output native-sessions`
   Use phos_render.exe on Windows.
3. Open http://127.0.0.1:8766/ on that computer. Choose style, seed and duration, generate, listen and download. The service binds exclusively to loopback; never expose it publicly.
4. For a CLI render:
   `python native-psy.py track --renderer "/path/to/phos_render" --style Full-On --seconds 420 --seed 1977 --stems --out psy-track`
   For A/B auditions: use the audition subcommand with --count 3 --seconds 60.

GitHub Pages is static: native-psy.html on Pages provides local-file listening and command preparation, **not remote/native synthesis**. Generated masters may be excerpts from a continuous Phosphene set rather than complete isolated arrangements; inspect the track/section report. No claim of artist-equivalent quality.

## Native sound banks
Install upstream [Surge XT](https://surge-synth-team.org/surge-xt/) and its Python bindings using the [official instructions](https://github.com/surge-synthesizer/surge#building-and-using-the-python-bindings).
Then run:
`python native-psy.py bank --patch "/path/to/patch.fxp" --notes 36,41,48 --out bass-bank`
Import the WAVs into a sampler supporting multisamples. The experimental Acid Groove Psy Real Sound Rack accepts root note names such as C2.wav or F2.wav on its feature branch; it currently converts to mono 24 kHz. Keep the 48 kHz stereo originals. Do not copy proprietary ROMs or use unlicensed sample packs.
The optional public CI bank uses four factory patches, twelve source notes, pinned Surge source. The [Surge FAQ](https://surge-synth-team.org/surge-xt/faq/) explains usage of rendered sounds.

## Verification
- [Native integration workflow](https://github.com/Nikoju1977/the-lovestronautes-machine/actions/workflows/native-psy.yml) uses the upstream versioned Linux package, 420 s render and PCM audit.
- [Surge bank workflow](https://github.com/Nikoju1977/the-lovestronautes-machine/actions/workflows/surge-psy-bank.yml) compiles and uses genuine Surge bindings.
- Jobs restricted to public repositories and standard runners, time bounded, compact artifacts retained one day. No secrets or paid service required.
- Neither engine is bundled; Phosphene AGPL-3.0 and Surge GPL-3.0 remain separate. No distribution of proprietary ROMs. Technical validation does not establish artistic quality.
