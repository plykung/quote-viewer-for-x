# Quote Viewer for X

A Chrome extension that shows the quotes and replies of an X post as an indented discussion thread. Posts that are quoted or linked inside the thread open beside it.

![Two threads side by side: a post pinned above its quotes and replies on the left, and a post linked from one of them on the right](docs/screenshot.png)

*The people and posts in this picture are made up.*

This project is not affiliated with X.

## Before you use it

The extension loads more posts by scrolling X and opening X pages out of sight in your logged-in tab. X may see this as automation and could limit or suspend your account. Use it at your own risk.

## Install

1. Download `quote-viewer-for-x-….zip` from the latest release on the Releases page and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped `quote-viewer-for-x` folder. Keep the folder, because Chrome runs the extension from it.
4. Refresh any open X tabs.

To update, replace the files in that folder with the new ones and click the reload icon on the extension's card. Chrome does not update it for you.

## Use

- On a post, click the thread icon under it.
- Inside a thread, click **thread** under any post to open its own thread in a new column.
- Hover over a line to see which post it starts from, and click it to go there.
- On a post's quotes page, click **Show thread view** in the title bar.
- For settings, click the extension's toolbar button while you are on X.

<img src="docs/settings.png" width="460" alt="The settings window, with its settings in three groups: Layout, Reading and Loading">

## Privacy

The extension has no server and collects nothing. Your settings are kept in Chrome's synced storage. To preview a linked post, it sends that post's ID to X's public preview service, without your cookies.

## Develop

There is no build step. Load this folder with **Load unpacked**, and run the tests with `node --test`.

To release, change `version` in `manifest.json`, commit, then push a tag with the same number:

```
git tag v0.2.0
git push origin v0.2.0
```

GitHub then tests the extension, zips it and adds it to the Releases page.

## License

[MIT](LICENSE)
