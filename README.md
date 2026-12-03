## Set up

You will need Node.js and npm installed, the installer here (https://nodejs.org/en) installs both.

Run the following commands:

```npm install```

Downloads the dependencies listed in ```package.json```

```npm run dev```

Starts the app. The terminal will display a local URL, open it to view the app. You can keep the terminal running, changes you save in the code will automatically appear in the browser without needing to rerun the command.

## AI feedback in Compare reference

Add a server-side `GEMINI_API_KEY` to `.env.local` in the project root and restart Vite. Optionally set `GEMINI_MODEL` to a Gemini model that accepts multiple videos and structured JSON. The default is `gemini-3.5-flash`.

```dotenv
GEMINI_API_KEY=your_key_here
```

Once both videos are loaded, **Get AI feedback** sends them to Gemini and returns an overview with up to four observations. Each clip must be under 50 MB. The server requests deletion of the uploaded files after processing. Keep the key in the server environment and use the same origin for the app and its API.

The endpoint is available with `npm run dev` and for local testing with `npm run preview`. A static `dist` deployment needs a server implementing `POST /api/reference-feedback`. Add authentication and rate limits before exposing a paid Gemini key through a public deployment.
