# Run and deploy your AI Content Suite app

This contains everything you need to run your app locally.

<img width="1049" height="1119" alt="image" src="https://github.com/user-attachments/assets/aabc8b36-f977-4d8b-80fc-5c3fb35e85b6" />

<img width="1049" height="1119" alt="image" src="https://github.com/user-attachments/assets/40aa91ca-8b7d-4353-b82d-239b39b867a3" />

<img width="1049" height="1119" alt="image" src="https://github.com/user-attachments/assets/2a4662bb-f3e3-4ac1-b933-f406ba89d2c9" />

<img width="1049" height="1119" alt="image" src="https://github.com/user-attachments/assets/1f2eee39-a5be-4be1-94a7-82d8beff9265" />

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Run the app:
   `npm run dev`
3. In the app, open **Manage AI Settings** and add API keys for the providers you plan to use. Keys are stored locally in your browser (nothing is baked into the build).

### Free default: Google Gemini

The app defaults to **Google Gemini** with the model alias `gemini-flash-latest`. Google keeps that alias pointed at its newest Flash release, which is the strongest model on the Gemini API free tier, so the app moves to new Flash generations without a code change.

1. Create a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. Paste it under **Google Gemini** in AI Settings. Refreshing the model list shows every text model your key can use.
3. If you hit free-tier rate limits (HTTP 429), switch to `gemini-flash-lite-latest`, which has higher free quotas.

Note: on the free tier, Google may use prompts and responses to improve its products. Don't send confidential material on a free key.

Other supported providers: OpenAI, OpenRouter, xAI, DeepSeek, Anthropic, and local Ollama. Knowledge-base embeddings default to `gemini-embedding-001` and use the same Gemini key.
