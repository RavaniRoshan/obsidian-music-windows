# Obsidian Music for Windows v3.7.2

This maintenance release restores Windows downloads and tightens the checks that run before publishing a build.

- Failed HLS, DASH, and other FFmpeg transcodes now return an error to the player. A decoder that fails before producing audio no longer serves an empty successful response.
- Windows release checks exercise a silent install, launch, uninstall, and playback and tagging with local fixtures in the packaged app.
- “Check for updates” now shows Windows release notes from the same project that provides the installer.
- Updated affected transitive build and updater dependencies. Excluded website assets from the desktop package.

Choose the x64 installer for Windows integration and automatic updates, or the portable executable to run without installing. The release includes a SHA-256 checksum file and the update manifest.
