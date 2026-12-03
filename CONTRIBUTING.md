# Screencap Contributor Guide

Screencap is a fork of [Cap](https://github.com/CapSoftware/Cap) by Cap Software and its contributors.
Most of the recorder comes from their work, and we are grateful for it.

## Bugs and suggestions

Report bugs and suggest features for Screencap at
https://github.com/ques123/screencap-web/issues.

## Improving the recorder

Changes to the recorder itself (capture, encoding, editing, the app's core behaviour) are best
contributed upstream to [Cap](https://github.com/CapSoftware/Cap), so everyone benefits.

## Building and running

See "Build it yourself" in [SCREENCAP.md](SCREENCAP.md). It lists the tools for Mac and Windows and
the build scripts (`scripts/build-from-source.sh` and `scripts/build-from-source.ps1`).
[README.md](README.md) has the commands for local development of the web app.

## Licence

The code is licensed under AGPL-3.0, except the `cap-camera*` and `scap-*` crates (MIT) and
third-party components, which keep their own licences. See [LICENSE](LICENSE) and [ASSETS.md](ASSETS.md).
