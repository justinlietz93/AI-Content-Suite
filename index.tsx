
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { applyThemeTokens } from './config/themeConfig';

declare var marked: any;

// Configure marked. Syntax highlighting is applied after sanitization in enhanceCodeBlocks
// (marked >= 8 no longer supports the `highlight` option).
if (typeof marked !== 'undefined') {
  marked.setOptions({ breaks: true, gfm: true });
}

applyThemeTokens();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);