# Releasing Kindred Snap for iPhone

The project signs automatically and names no team (`DEVELOPMENT_TEAM` is empty): the release command passes the team,
because which developer account publishes is not decided yet. Simulator builds and tests need no team.

Run every command from `ios/KindredSnap`.

## 1. Check that it builds (no team, no signing)

```bash
xcodebuild archive -project KindredSnap.xcodeproj -scheme KindredSnap -configuration Release \
  -destination "generic/platform=iOS" -archivePath /tmp/KindredSnap.xcarchive CODE_SIGNING_ALLOWED=NO
```

This archive cannot be uploaded. It proves the Release build compiles and carries `PrivacyInfo.xcprivacy`.

## 2. Raise the build number

Every upload needs a build number App Store Connect has not seen for this version. Marketing version 1.0 and build 1 are
in the project (`MARKETING_VERSION`, `CURRENT_PROJECT_VERSION`). Raise the build for each upload, either in the project
or on the command line:

```bash
xcodebuild archive ... CURRENT_PROJECT_VERSION=2
```

A new public version raises `MARKETING_VERSION` (1.0.1, 1.1) and may start the build again at 1.

## 3. Archive signed, for the App Store

```bash
TEAM=XXXXXXXXXX   # the publishing account's Team ID, from developer.apple.com > Membership
xcodebuild archive -project KindredSnap.xcodeproj -scheme KindredSnap -configuration Release \
  -destination "generic/platform=iOS" -archivePath build/KindredSnap.xcarchive \
  DEVELOPMENT_TEAM="$TEAM" CURRENT_PROJECT_VERSION=1 -allowProvisioningUpdates
```

`-allowProvisioningUpdates` lets Xcode create the App ID `dev.kindred.snap`, the certificate and the profile. The Mac
must be signed in to that account in Xcode > Settings > Accounts, or pass an App Store Connect API key with
`-authenticationKeyPath`, `-authenticationKeyID` and `-authenticationKeyIssuerID`.

## 4. Export and upload

Write `ExportOptions.plist` (not committed, because it names the team):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>method</key><string>app-store-connect</string>
	<key>signingStyle</key><string>automatic</string>
	<key>teamID</key><string>XXXXXXXXXX</string>
	<key>destination</key><string>upload</string>
</dict>
</plist>
```

```bash
xcodebuild -exportArchive -archivePath build/KindredSnap.xcarchive \
  -exportOptionsPlist ExportOptions.plist -exportPath build/export -allowProvisioningUpdates
```

With `destination` set to `upload`, the export sends the build to App Store Connect. Set it to `export` to write an
`.ipa` to `build/export` and upload it with Transporter instead.

## What the build already holds

- `ITSAppUsesNonExemptEncryption` = NO: the app uses only the system's HTTPS and SHA-256 hashing, so no export
  compliance questions are asked on each upload.
- `NSAllowsLocalNetworking` is in Debug only, for the local test server on 127.0.0.1. `Config/Info.plist` is
  preprocessed: Debug defines `SNAP_LOCAL_NETWORKING`, and Release leaves the key out.
- `KindredSnap/PrivacyInfo.xcprivacy`: no tracking, no required-reason API, and the data types listed in the PR that
  added it.

## Still done by hand

- Choose the publishing developer account, and register the bundle id `dev.kindred.snap` under it (or let step 3 do it).
- In App Store Connect: create the app record, then fill in the privacy answers (they must match `PrivacyInfo.xcprivacy`),
  the age rating, the privacy policy URL, the support URL, screenshots, the description and review notes. Review needs a
  sign-in it can use: a demo account, or notes on how to sign in.
- Set `ACCOUNT_FORGET_SECRET` on the server (Vercel) before release, so a deleted account cannot take a second free scan.
- Sign in with Apple: revoke the person's Apple tokens when the account is deleted. The place is marked in
  `src/lib/server/deleteAccount.ts`; Kindred ID holds the tokens.
- App icon and launch screen review; TestFlight testing on a real device.
