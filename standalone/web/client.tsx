import React from 'react';
import {createRoot} from 'react-dom/client';
import WalletApp from '../../app/wallet-app';
import '../../app/globals.css';
createRoot(document.getElementById('root')!).render(<WalletApp/>);
