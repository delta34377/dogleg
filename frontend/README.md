# Dogleg frontend

Dogleg's notes come first; the Create React App boilerplate follows. The
full technical briefing is [docs/ai_context.md](../docs/ai_context.md).

## Before you change how the app starts

- `public/index.html` holds the **boot guard**: an inline script that shows
  "Loading Dogleg…" and, if the app's code fails to download or start, a
  card with Try again and a code (E1-E5) instead of a blank white page.
  Keep it in `<head>` before Google's tag and the app's own files, keep it
  plain ES5, and keep the `<noscript>` style next to it (it hides the
  placeholder when JavaScript is off). Nothing, the splash included, can
  be drawn before `main.css` has arrived. Tests: `src/bootGuard.test.js`.
- `src/service-worker.js` is a small service worker for the installed
  iPhone app only (registered by `src/serviceWorkerRegistration.js`).
  **Never delete it, and never revert the pull request that added it, to
  switch it off**: phones keep an installed worker until they download one
  that removes itself. Set `REACT_APP_SW_OFF=1` in Vercel (Production) and
  redeploy instead.
- Codes, kill switch and checks: "When the app doesn't open" in
  [docs/ai_context.md](../docs/ai_context.md#when-the-app-doesnt-open-boot-guard-and-service-worker).
- `vercel.json`'s catch-all skips `/static/`, so a missing code file gets a
  404, not `index.html`.

# Getting Started with Create React App

This project was bootstrapped with [Create React App](https://github.com/facebook/create-react-app).

## Available Scripts

In the project directory, you can run:

### `npm start`

Runs the app in the development mode.\
Open [http://localhost:3000](http://localhost:3000) to view it in your browser.

The page will reload when you make changes.\
You may also see any lint errors in the console.

### `npm test`

Launches the test runner in the interactive watch mode.\
See the section about [running tests](https://facebook.github.io/create-react-app/docs/running-tests) for more information.

### `npm run build`

Builds the app for production to the `build` folder.\
It correctly bundles React in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.\
Your app is ready to be deployed!

See the section about [deployment](https://facebook.github.io/create-react-app/docs/deployment) for more information.

### `npm run eject`

**Note: this is a one-way operation. Once you `eject`, you can't go back!**

If you aren't satisfied with the build tool and configuration choices, you can `eject` at any time. This command will remove the single build dependency from your project.

Instead, it will copy all the configuration files and the transitive dependencies (webpack, Babel, ESLint, etc) right into your project so you have full control over them. All of the commands except `eject` will still work, but they will point to the copied scripts so you can tweak them. At this point you're on your own.

You don't have to ever use `eject`. The curated feature set is suitable for small and middle deployments, and you shouldn't feel obligated to use this feature. However we understand that this tool wouldn't be useful if you couldn't customize it when you are ready for it.

## Learn More

You can learn more in the [Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).

To learn React, check out the [React documentation](https://reactjs.org/).

### Code Splitting

This section has moved here: [https://facebook.github.io/create-react-app/docs/code-splitting](https://facebook.github.io/create-react-app/docs/code-splitting)

### Analyzing the Bundle Size

This section has moved here: [https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size](https://facebook.github.io/create-react-app/docs/analyzing-the-bundle-size)

### Making a Progressive Web App

This section has moved here: [https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app](https://facebook.github.io/create-react-app/docs/making-a-progressive-web-app)

### Advanced Configuration

This section has moved here: [https://facebook.github.io/create-react-app/docs/advanced-configuration](https://facebook.github.io/create-react-app/docs/advanced-configuration)

### Deployment

This section has moved here: [https://facebook.github.io/create-react-app/docs/deployment](https://facebook.github.io/create-react-app/docs/deployment)

### `npm run build` fails to minify

This section has moved here: [https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify](https://facebook.github.io/create-react-app/docs/troubleshooting#npm-run-build-fails-to-minify)
