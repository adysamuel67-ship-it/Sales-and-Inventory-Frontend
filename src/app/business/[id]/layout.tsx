'use client'

import { useEffect } from 'react'
import { useRouter, useParams, usePathname } from 'next/navigation'
import { useAuth } from '@/lib/auth'
import { adminAPI } from '@/lib/api'
import { isSuperAdminUser } from '@/lib/utils'
import DashboardLayout from '@/components/DashboardLayout'
import AppLoadingSplash from '@/components/AppLoadingSplash'

export default function BusinessLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const router = useRouter()
  const params = useParams()
  const pathname = usePathname()
  const { isAuthenticated, isLoading, profileLoaded, isVerified, user, currentBusiness, businesses, businessesLoaded, fetchBusinesses, switchBusiness, setBusinessRole } = useAuth()
  const businessId = params?.id as string
  const isUnverified = user?.is_verified === false
  const isChatRoute = pathname === `/business/${businessId}/chat`

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/login')
    }
  }, [isLoading, isAuthenticated, router])

  useEffect(() => {
    if (profileLoaded && isAuthenticated && isUnverified) {
      router.replace('/verify')
    }
  }, [profileLoaded, isAuthenticated, isUnverified, router])

  useEffect(() => {
    if (isAuthenticated && businesses.length === 0) {
      fetchBusinesses()
    }
  }, [isAuthenticated, businesses.length, fetchBusinesses])

  useEffect(() => {
    if (businessId && businesses.length > 0 && currentBusiness?.business_id !== parseInt(businessId)) {
      const biz = businesses.find((b) => b.business_id === parseInt(businessId))
      if (biz) {
        switchBusiness(biz)
      } else if (isSuperAdminUser(user) && currentBusiness?.business_id !== parseInt(businessId)) {
        switchBusiness({ business_id: parseInt(businessId), name: `Business #${businessId}`, role: 'admin' } as any)
      }
    }
  }, [businessId, businesses, currentBusiness?.business_id, switchBusiness, user])

  // Fetch business-specific role for the current user
  const isSuperAdmin = isSuperAdminUser(user)
  useEffect(() => {
    if (user?.id && isAuthenticated && profileLoaded && businessId) {
      adminAPI.getMemberByUser(user.id).then((res) => {
        const data = res.data
        let memberRole: string | undefined
        if (Array.isArray(data)) {
          const bizMember = data.find((m: any) => String(m.business_id) === businessId)
          if (bizMember) {
            memberRole = bizMember.role
          } else if (!isSuperAdmin && data.length > 0) {
            memberRole = data[0].role
          }
        } else if (data && typeof data === 'object') {
          memberRole = data.role
        }
        if (memberRole) {
          setBusinessRole(memberRole)
        } else if (currentBusiness?.role) {
          setBusinessRole(currentBusiness.role)
        }
      }).catch(() => {
        if (currentBusiness?.role) {
          setBusinessRole(currentBusiness.role)
        }
      })
    }
  }, [user?.id, isAuthenticated, profileLoaded, businessId, setBusinessRole, currentBusiness?.role, isSuperAdmin])

  if (isLoading || !isAuthenticated || !profileLoaded) {
    return <AppLoadingSplash message="Preparing your workspace..." />
  }

  if (user && !user.is_verified) {
    router.replace('/verify')
    return null
  }

  if (!businessId || isNaN(parseInt(businessId))) {
    router.replace('/businesses')
    return null
  }

  // When the business list is loaded, a URL for a business the user does not
  // have (e.g. one that was just deleted) must not render its workspace.
  if (businessesLoaded && !businesses.find((b) => b.business_id === parseInt(businessId)) && !isSuperAdminUser(user)) {
    router.replace('/businesses')
    return null
  }

  if (isChatRoute) {
    return <div className="min-h-dvh">{children}</div>
  }

  return (
    <DashboardLayout businessId={businessId}>
      {children}
    </DashboardLayout>
  )
}
