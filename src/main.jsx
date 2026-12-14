import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { ChatNotificationsProvider } from './context/ChatNotificationsContext';
import { RankProvider } from './context/RankContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './components/ui';
import './index.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <RankProvider>
              <ChatNotificationsProvider>
                <App />
              </ChatNotificationsProvider>
            </RankProvider>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
