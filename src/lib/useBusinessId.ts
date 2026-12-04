'use client'

import { useAuth } from '@/lib/auth'

export function useBusinessId() {
  const { currentBusiness, businessesLoading, businessesLoaded, isLoading, profileLoaded } = useAuth()
  // A signed-in user with a business must never be shown the "create or join"
  // empty state while their profile/business list is still in flight. Wait for
  // the first businesses load to finish before deciding the list is empty.
  const loading = isLoading || !profileLoaded || businessesLoading || !businessesLoaded
  return {
    businessId: currentBusiness?.business_id ?? null,
    loading,
    error: currentBusiness ? '' : loading ? '' : 'No business selected. Create or join a business first.',
  }
}
