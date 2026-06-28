import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { fetchAdminMe, setAdminEmail } from '../lib/adminApi'

export function useAdmin() {
  const { user } = useAuth()
  const [isAdmin, setIsAdmin] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!user?.email) {
      setAdminEmail(null)
      setIsAdmin(false)
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    const email = user.email.toLowerCase()
    setAdminEmail(email)

    void fetchAdminMe(email)
      .then(me => {
        if (!cancelled) setIsAdmin(me.admin)
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => { cancelled = true }
  }, [user?.email])

  return { isAdmin, loading }
}
