# Third-party dependencies and terms

The original workflow code does not change the licenses of dependencies or tools downloaded by the installer. Tool archives/models are downloaded from their publishers; they are not bundled in the source release. Preserve notices included in their archives. Review terms applicable to your use before installation or redistribution.

| Component | Upstream terms/source |
| --- | --- |
| Remotion 4 and its packages | [Remotion License](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md): eligibility-based free use and Company License requirements. Not relicensed by this project. |
| Claude Code | [Anthropic commercial terms](https://www.anthropic.com/legal/commercial-terms) and applicable account/service terms; the downloaded native package retains its LICENSE.md. Account and usage are separate. |
| Node.js | [Node license and bundled third-party notices](https://github.com/nodejs/node/blob/main/LICENSE) |
| pnpm | [MIT](https://github.com/pnpm/pnpm/blob/main/LICENSE) |
| React | [MIT](https://github.com/facebook/react/blob/main/LICENSE) |
| TypeScript | [Apache-2.0](https://github.com/microsoft/TypeScript/blob/main/LICENSE.txt) |
| Tailwind CSS | [MIT](https://github.com/tailwindlabs/tailwindcss/blob/main/LICENSE) |
| whisper.cpp | [MIT](https://github.com/ggml-org/whisper.cpp/blob/master/LICENSE) |
| Whisper model | [Model repository](https://huggingface.co/ggerganov/whisper.cpp), derived from [OpenAI Whisper](https://github.com/openai/whisper/blob/main/LICENSE) |
| OpenCV frontal-face Haar cascade | [Cascade data](https://github.com/opencv/opencv/tree/4.12.0/data/haarcascades) under the Intel License Agreement for Open Source Computer Vision Library (BSD-style, retained in the XML header). Downloaded by the installer for local framing review; not bundled in the source release. |
| Silero VAD | [VAD repository](https://github.com/snakers4/silero-vad) and [converted model](https://huggingface.co/ggml-org/whisper-vad) |
| FFmpeg Gyan full Windows build | [Build publisher](https://www.gyan.dev/ffmpeg/builds/) and [FFmpeg legal information](https://ffmpeg.org/legal.html). Build options affect licensing. Retain the downloaded archive's license/readme; this source release does not redistribute the binaries. |
| Python embeddable runtime | [Python license](https://docs.python.org/3/license.html); PSF and bundled notices |
| auto-editor | [Upstream license](https://github.com/WyattBlue/auto-editor/blob/master/LICENSE), including its native binary's bundled components |
| Geist / Geist Mono | [SIL Open Font License](https://github.com/vercel/geist-font/blob/main/LICENSE) |
| Render browser | Downloaded by Remotion; Chromium/Chrome for Testing retain their own licenses and notices |
| Visual C++ runtime | Microsoft terms shown by its signed redistributable installer; installed only if missing |

The B-roll icons in `src/broll/glyphs.ts` and the sounds made by `scripts/lib/premium-sfx.mjs` are original to this project: the icons are drawn as code and the sounds are computed, with no third-party icon set, sample or recording included. Common symbols such as a cloud, a lock or a magnifier naturally resemble other drawings of the same object. They are not logos and do not suggest any affiliation.

This list is not a substitute for a version-specific dependency/license inventory before publication. Do not advertise the whole dependency stack as unrestricted open source. The code's license does not grant ownership of brands, logos, user footage, third-party media or hosted AI accounts.

See the [current Windows dependency inventory](docs/DEPENDENCY-LICENSES.md) and [source-only license review](docs/LICENSE-REVIEW.md). The unused UNLICENSED transitions package was removed. Missing vendor metadata remains recorded accurately and is bound to explicit upstream-download-only decisions; dependencies/tool binaries are excluded from the source artifact. Each user must satisfy Remotion eligibility/commercial terms. Bundled runtime/container redistribution requires a separate review.

## Review Studio typography

Geist and Geist Mono Latin variable WOFF2 files from Fontsource.

Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://openfontlicense.org


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded, 
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
