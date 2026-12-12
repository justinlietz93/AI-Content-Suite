import React from 'react';
import type { ProcessingError } from '../../types';
import { XCircleIcon } from '../icons/XCircleIcon';

interface ErrorPanelProps {
  error: ProcessingError;
  /** Label for the action button, e.g. "Try Again" or "Dismiss". */
  actionLabel: string;
  onAction: () => void;
}

/**
 * Inline alert showing a processing error, optional technical details, and one recovery action.
 */
export const ErrorPanel: React.FC<ErrorPanelProps> = ({ error, actionLabel, onAction }) => (
  <div className="mt-8 p-4 bg-red-900 border border-red-700 rounded-lg text-red-100 animate-fade-in-scale" role="alert">
    <div className="flex items-center mb-2">
      <XCircleIcon className="w-6 h-6 mr-2" aria-hidden="true" />
      <h3 className="text-lg font-semibold">Error</h3>
    </div>
    <p className="text-sm">{error.message}</p>
    {error.details && (
      <details className="mt-2 text-xs">
        <summary>Show Details</summary>
        <pre className="whitespace-pre-wrap break-all bg-red-800 p-2 rounded mt-1">{error.details}</pre>
      </details>
    )}
    <button
      onClick={onAction}
      className="mt-4 w-full px-6 py-2 bg-red-700 text-white font-semibold rounded-lg hover:bg-red-600 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-surface"
    >
      {actionLabel}
    </button>
  </div>
);
