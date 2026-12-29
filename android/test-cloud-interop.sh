#!/usr/bin/env bash
# Use only the local demo emulators. Each invocation creates a fresh disposable workspace.
set -euo pipefail
cd "$(dirname "$0")/.."
export VITE_APP_FIREBASE_EMULATORS=true
export VITE_APP_FIREBASE_CONFIG='{"apiKey":"demo-api-key","authDomain":"demo-dyldraw.firebaseapp.com","projectId":"demo-dyldraw","storageBucket":"demo-dyldraw.appspot.com","appId":"1:1234567890:web:0123456789abcdef"}'
DYLDRAW_TEST_ID=$(node -e 'console.log(require("node:crypto").randomBytes(10).toString("hex"))')
export DYLDRAW_TEST_ID
DYLDRAW_EXCHANGE=write yarn test:app run excalidraw-app/tests/androidCloudInterop.test.ts
(cd android && ./gradlew connectedQaAndroidTest -Pdyldraw.emulators=true \
  "-Pandroid.testInstrumentationRunnerArguments.dyldrawRun=$DYLDRAW_TEST_ID")
DYLDRAW_EXCHANGE=read yarn test:app run excalidraw-app/tests/androidCloudInterop.test.ts
