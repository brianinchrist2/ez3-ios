/**
 * Test: clip-analysis getForGame — C-2 fix verification
 * Scenario: >3 pending clips should only trigger first 3 Bridge refresh + point queries,
 * with remaining clips preserving original state (not overwritten by full query)
 */

const { db } = require('../utils/db');
const { getAiAnalysisDetail } = require('./ai2');
const { getForGame } = require('./clip-analysis');

// Mock dependencies
jest.mock('../utils/db');
jest.mock('./ai2');

describe('getForGame — C-2 (Parallel refresh + targeted point queries)', () => {
  let mockDbCollection;

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock db.collection(COLLECTION).where().get() for initial fetch
    mockDbCollection = {
      where: jest.fn().mockReturnThis(),
      doc: jest.fn().mockReturnThis(),
      get: jest.fn(),
      remove: jest.fn()
    };

    db.collection.mockReturnValue(mockDbCollection);
  });

  test('with 5 pending clips, only first 3 trigger AI Bridge + point refresh', async () => {
    // Setup: 5 clips — 3 pending, 2 processing, rest completed
    const mockClips = [
      { _id: 'clip1', status: 'queued', category: 'Game' },
      { _id: 'clip2', status: 'processing', category: 'Game' },
      { _id: 'clip3', status: 'queued', category: 'Game' },
      { _id: 'clip4', status: 'processing', category: 'Game' },
      { _id: 'clip5', status: 'completed', category: 'Game' }
    ];

    // Initial full query returns all 5
    mockDbCollection.where.mockReturnThis();
    mockDbCollection.get.mockResolvedValueOnce({ data: mockClips });

    // Mock getAiAnalysisDetail calls
    getAiAnalysisDetail.mockResolvedValue({ success: true });

    // Mock point queries for triggered clips (clip1, clip2, clip3 only)
    const pointQueryResolves = {
      clip1: { data: { _id: 'clip1', status: 'completed', category: 'Game' } }, // UPDATED
      clip2: { data: { _id: 'clip2', status: 'completed', category: 'Game' } }, // UPDATED
      clip3: { data: { _id: 'clip3', status: 'processing', category: 'Game' } }  // Still pending
    };

    mockDbCollection.doc.mockImplementation((docId) => ({
      get: jest.fn().mockResolvedValue(pointQueryResolves[docId] || { data: null })
    }));

    // Execute
    const result = await getForGame({ gameId: 'game1', teamId: 'team1' });

    // Verify: getAiAnalysisDetail called exactly 3 times (for triggered clips)
    expect(getAiAnalysisDetail).toHaveBeenCalledTimes(3);
    expect(getAiAnalysisDetail).toHaveBeenCalledWith({ id: 'clip1' });
    expect(getAiAnalysisDetail).toHaveBeenCalledWith({ id: 'clip2' });
    expect(getAiAnalysisDetail).toHaveBeenCalledWith({ id: 'clip3' });

    // Verify: db.collection().where().get() called once (initial fetch)
    expect(mockDbCollection.where).toHaveBeenCalledTimes(1);
    expect(mockDbCollection.where).toHaveBeenCalledWith({ gameId: 'game1', teamId: 'team1' });

    // Verify: Point queries called 3 times (for triggered clips only)
    expect(mockDbCollection.doc).toHaveBeenCalledTimes(3);
    expect(mockDbCollection.doc).toHaveBeenCalledWith('clip1');
    expect(mockDbCollection.doc).toHaveBeenCalledWith('clip2');
    expect(mockDbCollection.doc).toHaveBeenCalledWith('clip3');

    // Verify: Result list has 5 clips with correct updated states
    expect(result.success).toBe(true);
    expect(result.data).toHaveLength(5);

    // clip1 and clip2 should be updated to 'completed'
    expect(result.data[0]).toEqual({ _id: 'clip1', status: 'completed', category: 'Game' });
    expect(result.data[1]).toEqual({ _id: 'clip2', status: 'completed', category: 'Game' });

    // clip3 should be updated to 'processing'
    expect(result.data[2]).toEqual({ _id: 'clip3', status: 'processing', category: 'Game' });

    // clip4 should remain unchanged (not in triggered set)
    expect(result.data[3]).toEqual({ _id: 'clip4', status: 'processing', category: 'Game' });

    // clip5 should remain unchanged (not pending)
    expect(result.data[4]).toEqual({ _id: 'clip5', status: 'completed', category: 'Game' });
  });

  test('with 2 pending clips, both trigger AI Bridge + point refresh', async () => {
    const mockClips = [
      { _id: 'clip1', status: 'queued', category: 'Game' },
      { _id: 'clip2', status: 'processing', category: 'Game' }
    ];

    mockDbCollection.where.mockReturnThis();
    mockDbCollection.get.mockResolvedValueOnce({ data: mockClips });

    getAiAnalysisDetail.mockResolvedValue({ success: true });

    const pointQueryResolves = {
      clip1: { data: { _id: 'clip1', status: 'completed', category: 'Game' } },
      clip2: { data: { _id: 'clip2', status: 'completed', category: 'Game' } }
    };

    mockDbCollection.doc.mockImplementation((docId) => ({
      get: jest.fn().mockResolvedValue(pointQueryResolves[docId] || { data: null })
    }));

    const result = await getForGame({ gameId: 'game1', teamId: 'team1' });

    expect(getAiAnalysisDetail).toHaveBeenCalledTimes(2);
    expect(mockDbCollection.doc).toHaveBeenCalledTimes(2);
    expect(result.success).toBe(true);
    expect(result.data).toHaveLength(2);
  });

  test('point query failure should not break merge (graceful fallback)', async () => {
    const mockClips = [
      { _id: 'clip1', status: 'queued', category: 'Game' },
      { _id: 'clip2', status: 'processing', category: 'Game' },
      { _id: 'clip3', status: 'completed', category: 'Game' }
    ];

    mockDbCollection.where.mockReturnThis();
    mockDbCollection.get.mockResolvedValueOnce({ data: mockClips });

    getAiAnalysisDetail.mockResolvedValue({ success: true });

    // Point query for clip1 fails
    mockDbCollection.doc.mockImplementation((docId) => ({
      get: jest.fn().mockRejectedValueOnce(new Error('DB error'))
    }));

    const result = await getForGame({ gameId: 'game1', teamId: 'team1' });

    // Should still succeed, with original clip1 state preserved
    expect(result.success).toBe(true);
    expect(result.data).toHaveLength(3);
    expect(result.data[0]).toEqual({ _id: 'clip1', status: 'queued', category: 'Game' }); // Original preserved
  });
});
