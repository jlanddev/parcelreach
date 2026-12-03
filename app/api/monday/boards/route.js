import { NextResponse } from 'next/server';
import { listPartnerBoards, getBoardMentions } from '@/lib/monday';

// Partner boards to offer as push targets in the card dropdown. Each board also
// carries its @mentionable people so the thread composer can tag them.
export async function GET() {
  try {
    const boards = (await listPartnerBoards()).map((b) => ({ ...b, people: getBoardMentions(b.id) }));
    return NextResponse.json({ boards });
  } catch (err) {
    console.error('[monday boards]', err);
    return NextResponse.json({ error: err.message || 'Failed to load boards' }, { status: 500 });
  }
}
