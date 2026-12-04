'use client'

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { profileAPI, businessAPI, setTokenRefreshCallback, setAuthLogoutCallback, getUserIdFromToken, tryProactiveRefresh, startAutoRefresh, stopAutoRefresh, isTokenExpired, decodeJwt, resetLogoutGuard } from '@/lib/api'
import { SUPER_ADMIN_EMAIL, extractArray, isDeletedBusiness } from '@/lib/utils'
import { setActiveCurrency, currencyForCountry, normalizeCurrency, getStoredCurrency, DEFAULT_CURRENCY } from '@/lib/currency'
import { clearOfflineData } from '@/lib/offlineSync'

interface User {
  id: number
  name: string
  email: string
  phone: string
  role: string
  business_role?: string
  business_id?: number
  member_id?: number
  is_verified?: boolean
  is_active?: boolean
  created_at?: string
  country_code?: string
  currency?: string
}

interface Business {
  business_id: number
  name: string
  is_active?: boolean
  is_deleted?: boolean
  members?: number
  role?: string
}

interface AuthContextType {
  user: User | null
  token: string | null
  refreshToken: string | null
  isLoading: boolean
  profileLoaded: boolean
  login: (token: string, user: User | null, refreshToken?: string) => void
  logout: () => void
  fetchProfile: () => Promise<User | null>
  setBusinessRole: (role: string) => void
  isAuthenticated: boolean
  isVerified: boolean
  currency: string
  businesses: Business[]
  currentBusiness: Business | null
  switchBusiness: (business: Business) => void
  fetchBusinesses: () => Promise<void>
  businessesLoading: boolean
  businessesLoaded: boolean
  pendingVerificationEmail: string | null
  setPendingVerification: (email: string | null) => void
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  token: null,
  refreshToken: null,
  isLoading: true,
  profileLoaded: false,
  login: () => {},
  logout: () => {},
  fetchProfile: async () => null,
  setBusinessRole: () => {},
  isAuthenticated: false,
  isVerified: false,
  currency: DEFAULT_CURRENCY,
  businesses: [],
  currentBusiness: null,
  switchBusiness: () => {},
  fetchBusinesses: async () => {},
  businessesLoading: false,
  businessesLoaded: false,
  pendingVerificationEmail: null,
  setPendingVerification: () => {},
})

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [refreshTokenValue, setRefreshTokenValue] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [businesses, setBusinesses] = useState<Business[]>([])
  const [currentBusiness, setCurrentBusiness] = useState<Business | null>(null)
  const [businessesLoading, setBusinessesLoading] = useState(false)
  const [businessesLoaded, setBusinessesLoaded] = useState(false)
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null)
  const [profileLoaded, setProfileLoaded] = useState(false)

  const setPendingVerification = useCallback((email: string | null) => {
    setPendingVerificationEmail(email)
  }, [])

  const fetchBusinesses = useCallback(async () => {
    setBusinessesLoading(true)
    try {
      const res = await businessAPI.myBusinesses()
      // The endpoint normally returns an array of { business, members }, but
      // some deployments wrap it (e.g. { businesses: [...] }). extractArray
      // unwraps either shape, so a user who owns a business never falls
      // through to the empty "create or join" state by mistake.
      const data = extractArray(res.data)
      const mapped: Business[] = data
        .map((item: any) => {
          const biz = item.business || item
          return {
            business_id: biz.business_id ?? biz.id,
            name: biz.name || 'Unnamed',
            is_active: biz.is_active,
            is_deleted: biz.is_deleted ?? item.is_deleted,
            members: item.members,
            role: item.role || biz.role || undefined,
          }
        })
        // Soft-deleted businesses keep their membership rows, so the API still
        // returns them. They must never appear in the picker or be restored as
        // the current business.
        .filter((biz) => biz.business_id != null && !isDeletedBusiness(biz))
      setBusinesses(mapped)

      const storedBizId = localStorage.getItem('current_business_id')
      const storedId = storedBizId ? parseInt(storedBizId) : NaN
      const found = Number.isFinite(storedId)
        ? mapped.find((b) => b.business_id === storedId)
        : undefined

      if (found) {
        setCurrentBusiness(found)
        return
      }

      // The stored selection no longer exists (it was deleted or left), so
      // fall back to the first remaining business instead of keeping a stale
      // reference to the deleted one.
      const next = mapped.length > 0 ? mapped[0] : null
      setCurrentBusiness(next)
      if (next) {
        localStorage.setItem('current_business_id', String(next.business_id))
      } else {
        localStorage.removeItem('current_business_id')
      }
    } catch {
      // Failed to load businesses
    } finally {
      setBusinessesLoading(false)
      setBusinessesLoaded(true)
    }
  }, [])

  const switchBusiness = useCallback((business: Business) => {
    setCurrentBusiness(business)
    localStorage.setItem('current_business_id', String(business.business_id))
  }, [])

  const fetchProfile = useCallback(async (): Promise<User | null> => {
    try {
      const res = await profileAPI.getMyProfile()
      const data = res.data

      const tokenName = localStorage.getItem('user')
      let parsed: any = null
      try { parsed = tokenName ? JSON.parse(tokenName) : null } catch {}

      const token = localStorage.getItem('token')
      const jwtPayload = token ? decodeJwt(token) : null
      const iatDate = jwtPayload?.iat ? new Date(jwtPayload.iat * 1000).toISOString() : undefined

      const countryCode = data.country_code || parsed?.country_code || undefined
      const profileUser: User = {
        id: data.user_id ?? data.id ?? parsed?.id,
        name: data.name || data.full_name || data.username || parsed?.name || (data.email || parsed?.email || '').split('@')[0] || 'User',
        email: data.email || parsed?.email || '',
        phone: data.phone || parsed?.phone || '',
        role: data.role || parsed?.role || 'user',
        business_id: data.business_id || data.business?.id || parsed?.business_id || undefined,
        member_id: data.member_id ?? parsed?.member_id ?? undefined,
        country_code: countryCode,
        currency: normalizeCurrency(data.currency || (countryCode ? currencyForCountry(countryCode) : parsed?.currency)),
        is_verified: data.is_verified ?? parsed?.is_verified ?? true,
        is_active: data.is_active ?? parsed?.is_active ?? true,
        created_at: data.created_at || data.date_joined || data.joined_at || parsed?.created_at || iatDate,
      }
      if (profileUser.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
        profileUser.role = 'super_admin'
      }
      setUser(profileUser)
      setActiveCurrency(profileUser.currency)
      localStorage.setItem('user', JSON.stringify(profileUser))
      setProfileLoaded(true)
      if (!profileUser.is_verified) {
        setPendingVerificationEmail(profileUser.email)
      }
      return profileUser
    } catch {
      setProfileLoaded(true)
      return null
    }
  }, [])

  const setBusinessRole = useCallback((role: string) => {
    setUser((prev) => {
      if (!prev) return prev
      const updated = { ...prev, business_role: role }
      localStorage.setItem('user', JSON.stringify(updated))
      return updated
    })
  }, [])

  const logout = useCallback(() => {
    stopAutoRefresh()
    // /auth/logout is a no-op on the server: signing out is purely
    // client-side. Delete both tokens (and the rest of the session) from
    // storage and redirect. Server tokens stay valid until they expire.
    localStorage.removeItem('token')
    localStorage.removeItem('refresh_token')
    localStorage.removeItem('user')
    localStorage.removeItem('current_business_id')
    setToken(null)
    setUser(null)
    setRefreshTokenValue(null)
    setBusinesses([])
    setCurrentBusiness(null)
    setBusinessesLoaded(false)
    setProfileLoaded(false)
    setActiveCurrency(DEFAULT_CURRENCY)
    void clearOfflineData()
    // Clearing state is not the same as signing out. The button lives on
    // /settings, which has no auth guard of its own, so without this the user
    // was left sitting on a signed-out page while the dialog promised they had
    // been returned to sign-in. Forced sign-outs (a dead refresh token) come
    // through here too, via the api.ts callback, so this is the one place that
    // can return the user to the sign-in page for every path.
    router.replace('/login')
  }, [router])

  useEffect(() => {
    setTokenRefreshCallback((newToken: string) => {
      setToken(newToken)
    })
    setAuthLogoutCallback(() => {
      logout()
    })
    return () => {
      setTokenRefreshCallback(null)
      setAuthLogoutCallback(null)
    }
  }, [logout])

  // The server no longer revokes tokens, so sign-out in one tab does not
  // propagate anywhere else on its own. localStorage fires a `storage` event
  // in every *other* tab when a key is removed, so a token removed by a
  // sign-out (or a forced logout) in one tab signs this tab out too. Other
  // devices stay logged in until their own tokens expire - that is inherent
  // to client-side revocation.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onStorage = (event: StorageEvent) => {
      if ((event.key === 'token' || event.key === 'refresh_token') && event.newValue === null) {
        logout()
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [logout])

  const fetchProfileRef = useRef(fetchProfile)
  const fetchBusinessesRef = useRef(fetchBusinesses)
  fetchProfileRef.current = fetchProfile
  fetchBusinessesRef.current = fetchBusinesses

  useEffect(() => {
    let cancelled = false
    const storedToken = localStorage.getItem('token')
    const storedRefreshToken = localStorage.getItem('refresh_token')
    const storedUser = localStorage.getItem('user')

    const profileTimeout = setTimeout(() => {
      if (!cancelled) setProfileLoaded(true)
    }, 8000)

    if (storedToken && storedUser && storedUser !== 'undefined') {
      setToken(storedToken)
      if (storedRefreshToken) setRefreshTokenValue(storedRefreshToken)
      try {
        const parsedUser: User = JSON.parse(storedUser)
        const currency = normalizeCurrency(
          parsedUser.currency || (parsedUser.country_code ? currencyForCountry(parsedUser.country_code) : undefined)
        )
        const hydratedUser = { ...parsedUser, currency }
        setUser(hydratedUser)
        setActiveCurrency(currency)
        localStorage.setItem('user', JSON.stringify(hydratedUser))
      } catch {
        localStorage.removeItem('user')
        setUser(null)
      }

      const init = async () => {
        setIsLoading(false)
        startAutoRefresh(3 * 60 * 1000)
        await fetchProfileRef.current()
        await fetchBusinessesRef.current()
        if (isTokenExpired(storedToken, 120) && storedRefreshToken) {
          tryProactiveRefresh().then((refreshed) => {
            if (cancelled) return
            if (refreshed) setToken(refreshed)
          }).catch(() => {})
        }
      }
      init()
    } else {
      if (storedUser === 'undefined') localStorage.removeItem('user')
      setIsLoading(false)
    }
    return () => {
      cancelled = true
      clearTimeout(profileTimeout)
      stopAutoRefresh()
    }
  }, [])

  const login = useCallback((newToken: string, newUser: User | null, newRefreshToken?: string) => {
    resetLogoutGuard()
    void clearOfflineData()
    localStorage.setItem('token', newToken)
    localStorage.removeItem('current_business_id')
    setBusinesses([])
    setCurrentBusiness(null)
    setBusinessesLoaded(false)
    if (newRefreshToken) {
      localStorage.setItem('refresh_token', newRefreshToken)
      setRefreshTokenValue(newRefreshToken)
    }
    if (newUser) {
      const currency = normalizeCurrency(
        newUser.currency || (newUser.country_code ? currencyForCountry(newUser.country_code) : getStoredCurrency())
      )
      const nextUser = { ...newUser, currency }
      localStorage.setItem('user', JSON.stringify(nextUser))
      setUser(nextUser)
      setActiveCurrency(currency)
    } else {
      setUser(null)
    }
    setToken(newToken)
    startAutoRefresh(3 * 60 * 1000)
    if (newUser && !newUser.is_verified) {
      setPendingVerificationEmail(newUser.email)
    } else {
      setPendingVerificationEmail(null)
    }
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        refreshToken: refreshTokenValue,
        isLoading,
        profileLoaded,
        login,
        logout,
        fetchProfile,
        setBusinessRole,
        isAuthenticated: !!token,
        isVerified: !!user?.is_verified,
        currency: normalizeCurrency(user?.currency || getStoredCurrency()),
        businesses,
        currentBusiness,
        switchBusiness,
        fetchBusinesses,
        businessesLoading,
        businessesLoaded,
        pendingVerificationEmail,
        setPendingVerification,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
