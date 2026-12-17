// Låtsas-Supabase för tester: inget nätverk, ingen riktig databas.
(function(){
  const ok = async () => ({ data: null, error: null });
  const q = () => { const o = { select: () => o, eq: () => o, order: () => o, single: ok, maybeSingle: ok, insert: () => o, update: () => o, upsert: () => o, then: (r) => r({ data: [], error: null }) }; return o; };
  window.supabase = { createClient: () => ({
    auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), getUser: async () => ({ data: { user: null } }) },
    storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({}), createSignedUrl: async () => ({ data: { signedUrl: "#" } }) }) },
    from: q, rpc: ok,
  }) };
})();
