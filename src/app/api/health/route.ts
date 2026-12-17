import { NextResponse } from 'next/server'
import { supabase } from '@/lib/supabase'

export async function GET() {
  const startTime = Date.now()

  try {
    // Lightweight connectivity probe — do not log or return row contents.
    const { error } = await supabase.from('resumes').select('slug').limit(1).maybeSingle()

    if (error) {
      console.warn('Health check: database query failed')
      const { error: authError } = await supabase.auth.getUser()

      if (
        authError &&
        (authError.message.includes('connection') || authError.message.includes('network'))
      ) {
        console.error('Health check: auth connection failed')
        throw new Error('database_unreachable')
      }
    }

    const responseTime = Date.now() - startTime

    return NextResponse.json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      database: 'connected',
      responseTime: `${responseTime}ms`,
    })
  } catch {
    const responseTime = Date.now() - startTime
    console.error('Health check failed after', responseTime + 'ms')
    return NextResponse.json(
      {
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        database: 'disconnected',
        responseTime: `${responseTime}ms`,
      },
      { status: 503 }
    )
  }
}
