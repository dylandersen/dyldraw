#!/usr/bin/env bash
# Exchange local test data with the site's real import and encryption code.
set -euo pipefail
cd "$(dirname "$0")/.."
export DYLDRAW_INTEROP=true
(cd android && ./gradlew :app:testQaUnitTest --rerun --tests 'com.dyldraw.InteropTest.writeAndroidDrawing')
yarn test:app run excalidraw-app/tests/androidInterop.test.ts
(cd android && ./gradlew :app:testQaUnitTest --rerun --tests 'com.dyldraw.InteropTest.readWebsiteDrawing')
