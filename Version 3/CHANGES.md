# Changes

## Version 3
**Fixed**
- Throwing many dice failed with "The throw did not settle". A die that rolled too far was rejected, and with
  many dice at least one almost always did. Every fall now ends in a valid position.
- When an animation failed, its results were saved but never shown. They are now always shown.
- Numbers above the limit were ignored without a message. Boxes now say what is wrong, accept commas, and
  the limit for a simulation is 1,000,000.
- Single throws used one of only a billion seeds. They now use the operating system's random source directly.
- Confidence intervals were shown for tiny samples, where they mean nothing.
- The library read every saved result each time it opened. It now reads only what it shows.

**Added**
- Live tracking of the current throw in the library
- Starting side saved with each throw, with a test of whether it matters
- Trackpad and mouse controls, hover to identify, click to look closer
- Runs test for independence, charts saved as an image, "Start new library"
- Warning on the stage when the coin or die is biased on purpose
- Lower detail on slow computers
- Automatic checks in `tests.py`

## Version 2
One pice coin, coin rain, turning with the mouse.

## Version 1
3D coin and die, library, tests, error rates, export.
