export default {
  async fetch(request) {
    return new Response(JSON.stringify({ status: 'OK', time: new Date().toISOString() }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
