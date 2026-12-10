import { createContext, useContext } from 'react'
import { useMatch } from 'react-router-dom'
import { useApiCollection } from './useApiWallets.js'
import { providerApi, walletApiMode } from './walletApi.js'

const VerificationContext = createContext({})
const awaitingConfirmation = result => result.status === 'pending' && !result.financially_eligible
const confirmation = { shouldPoll: awaitingConfirmation, intervalMs: 3_000, timeoutMs: 45_000 }

export function VerificationProvider({ children }) {
  const onVerificationPage = useMatch('/verification')
  const verification = useApiCollection(walletApiMode, providerApi.identity, onVerificationPage ? confirmation : undefined)
  return <VerificationContext.Provider value={verification}>{children}</VerificationContext.Provider>
}

export function useVerification() {
  return useContext(VerificationContext)
}
