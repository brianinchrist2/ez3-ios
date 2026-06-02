import EventEmitter from 'node:events';
import path from 'node:path';

export default {
  async fetch(request) {
    const ee = new EventEmitter();
    return new Response(JSON.stringify({ 
      status: 'OK', 
      nodeCompat: true,
      path: path.join('a', 'b'),
      eeWorks: ee instanceof EventEmitter
    }), { headers: { 'Content-Type': 'application/json' } });
  }
}
