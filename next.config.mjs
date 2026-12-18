export default {
  distDir:process.env.CRM_MAIL_PREVIEW==='true'?'.next-mail-preview':process.env.CRM_E2E==='true'?'.next-e2e':'.next',
  // Server Function arguments and auth URLs may contain passwords, content or
  // verification/reset tokens. Never forward them to development logs.
  logging:{serverFunctions:false,incomingRequests:false,browserToTerminal:false},
  async headers() {
    return [{source:'/:path*',headers:[
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'X-Frame-Options',value:'DENY'},
      {key:'Referrer-Policy',value:'no-referrer'},
      {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'},
    ]}];
  },
};
