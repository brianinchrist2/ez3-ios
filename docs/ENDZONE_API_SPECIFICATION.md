# EndZone API Specification

**Document Version:** 2.0  
**Last Updated:** 2026-06-03  
**API Version:** 8.1.0  
**Status:** Production (M1 Paid Plan)

---

## Table of Contents

1. [Overview](#overview)
2. [Deployment & Infrastructure](#deployment--infrastructure)
3. [Authentication & Authorization](#authentication--authorization)
4. [API Architecture](#api-architecture)
5. [Complete API Reference](#complete-api-reference)
   - [Storage APIs](#storage-apis)
   - [User APIs](#user-apis)
   - [Authentication (Public)](#authentication-public)
   - [Tactic APIs](#tactic-apis)
   - [Folder APIs](#folder-apis)
   - [Team APIs](#team-apis)
   - [Tournament APIs](#tournament-apis)
   - [Training APIs](#training-apis)
   - [Game APIs](#game-apis)
   - [Team Templates](#team-templates)
   - [Team Extensions (Notices, Discussions, Comments)](#team-extensions)
   - [Public Library APIs](#public-library-apis)
   - [Message APIs](#message-apis)
   - [Feedback APIs](#feedback-apis)
   - [AI Analysis APIs (V4)](#ai-analysis-apis-v4)
   - [AI Clip Classification](#ai-clip-classification)
   - [Activity & Stats APIs](#activity--stats-apis)
   - [Admin APIs](#admin-apis)
   - [Sync APIs](#sync-apis)
   - [Subscription & Billing APIs](#subscription--billing-apis)
   - [Cron Jobs & Maintenance](#cron-jobs--maintenance)
6. [Error Handling](#error-handling)
7. [Performance Metrics](#performance-metrics)
8. [Rate Limiting & Quotas](#rate-limiting--quotas)

---

## Overview

**EndZone API** is a comprehensive RPC-style REST backend for the EndZone tactical sports platform. It powers:

- **iOS App** (ez3-ios) — iPad-first cross-platform via uni-app
- **Web Platform** — Browser-based tactical board and team management
- **WeChat Mini-Program** — Original ez3 mini-program (legacy)
- **Cloud Sync** — Real-time tactical and team data synchronization

**Total Endpoints:** 148 RPC-style POST actions  
**Primary Language:** Node.js (WeChat CloudBase + Cloudflare Workers)  
**Primary Database:** MongoDB Atlas  
**Authorization:** JWT Bearer token (signed with AUTH_SECRET)

---

## Deployment & Infrastructure

### Production Deployment

| Aspect | Details |
|--------|---------|
| **Runtime** | Cloudflare Workers (M1 Paid Plan) |
| **Worker URL** | `https://endzone-api.brianinchrist2014.workers.dev` |
| **Compute Budget** | 10ms baseline → 30ms allowed (M1 Paid) |
| **Database** | MongoDB Atlas (3-node replica set, US-East region) |
| **R2 Storage** | Cloudflare R2 (binary data, images, videos) |
| **Pricing Tier** | M1 Paid ($5/month base + overage) |

### Test/Backup Deployment

| Aspect | Details |
|--------|---------|
| **Runtime** | Cloudflare Workers (same code) |
| **Worker URL** | `https://ez3-ios-api.brianinchrist2014.workers.dev` |
| **Purpose** | GFW bypass, testing environment |
| **Sync** | Both deployments run identical code |

### Health Check

```bash
GET /health

Response (200 OK):
{
  "status": "OK",
  "engine": "mongodb-atlas",
  "runtime": "cloudflare-workers",
  "eePatchApplied": true,
  "eeAbsorbedErrors": 0,
  "time": "2026-06-03T12:00:00.000Z"
}
```

---

## Authentication & Authorization

### JWT Token Structure

All protected endpoints require a **Bearer token** in the `Authorization` header:

```http
Authorization: Bearer <JWT_TOKEN>
```

**JWT Payload:**
```json
{
  "uid": "user_id_string",
  "type": "auth",
  "iat": 1717407600,
  "exp": 1717494000
}
```

**Token Lifetime:** 24 hours  
**Signing Algorithm:** HS256 (HMAC-SHA256)  
**Secret:** `AUTH_SECRET` (32+ chars, rotated quarterly)

### Public Actions (No JWT Required)

The following endpoints bypass JWT verification:

| Action | Purpose |
|--------|---------|
| `user.loginUser` | WeChat login (code → uid + token) |
| `user.loginWithApple` | Apple Sign-In (Apple ID → uid + token) |
| `user.getOpenId` | Retrieve OpenID for WeChat |
| `user.resolvePhoneCode` | SMS phone verification |
| `admin.getSystemConfig` | Fetch app config (version, ads, etc.) |
| `stats.generateDaily` | Cron trigger for daily stats |
| `team.dailyMaintenance` | Cron trigger for team maintenance |
| `tactic.getSharePreview` | Public tactic preview (no auth) |
| `subscription.listPlans` | Public pricing tiers |

### Account Tiers & Feature Gates

**Tiers:** `BASIC` → `TRIAL` → `TEAM` → `CLUB`

| Feature | BASIC | TRIAL | TEAM | CLUB |
|---------|-------|-------|------|------|
| Create Teams | ❌ | ✅ | ✅ | ✅ |
| Team Library | ❌ | ✅ | ✅ | ✅ |
| Unlimited Tactics | ❌ | ❌ | ✅ | ✅ |
| AI Analysis | ❌ | ❌ | ❌ | ✅ |
| Export/Share | ❌ | ✅ | ✅ | ✅ |
| Training Records | ❌ | ❌ | ✅ | ✅ |

---

## API Architecture

### Request Format (RPC-Style)

All API calls use **POST to `/api`** with action routing:

```http
POST /api HTTP/1.1
Host: endzone-api.brianinchrist2014.workers.dev
Authorization: Bearer <JWT_TOKEN>
Content-Type: application/json

{
  "type": "tactic.save",
  "tacticId": "tac_123",
  "name": "5v5 Triangle Attack",
  "teamId": "team_456",
  "content": "{...canvas_data...}"
}
```

### Response Format

All responses follow a **unified envelope**:

```json
{
  "success": true,
  "data": { ...response_payload... },
  "errCode": null,
  "errMsg": null
}
```

**Error Response:**
```json
{
  "success": false,
  "data": null,
  "errCode": "MISSING_BEARER_TOKEN",
  "errMsg": "Missing bearer token in Authorization header"
}
```

### Dispatcher Logic

1. Extract `type` from request body
2. Look up action in `routeMap` (in index.js)
3. Verify JWT (unless action is in PUBLIC_ACTIONS)
4. Route to controller method
5. Return unified response envelope
6. Log performance metrics (warn if >1500ms)

---

## Complete API Reference

### Storage APIs

Store and retrieve files from Cloudflare R2.

#### `storage.getUploadUrl`

Get a presigned URL to upload a file directly to R2.

**Access:** Protected (JWT required)

**Request:**
```json
{
  "type": "storage.getUploadUrl",
  "prefix": "teams/team_123",
  "filename": "tactic_123.json",
  "contentType": "application/json"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "uploadUrl": "https://...",
    "headers": { "Content-Type": "application/json" }
  }
}
```

#### `storage.getUploadToken`

Get a token for cloud-based upload (legacy CloudBase support).

**Access:** Protected (JWT required)

**Request:**
```json
{
  "type": "storage.getUploadToken",
  "prefix": "teams/team_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "token": "...",
    "bucket": "...",
    "region": "..."
  }
}
```

---

### User APIs

Manage user profiles, stats, and subscription state.

#### `user.loginUser` (Public)

Authenticate via WeChat OAuth code.

**Access:** Public (no JWT)

**Request:**
```json
{
  "type": "user.loginUser",
  "code": "<wechat_oauth_code>"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "uid": "user_12345",
    "token": "<jwt_token>",
    "profile": {
      "nickName": "张三",
      "avatarUrl": "https://...",
      "city": "Beijing"
    },
    "account_level": "TRIAL"
  }
}
```

#### `user.loginWithApple` (Public)

Authenticate via Apple Sign-In.

**Access:** Public (no JWT)

**Request:**
```json
{
  "type": "user.loginWithApple",
  "identityToken": "<apple_jwt>",
  "user": { "name": {...}, "email": "..." }
}
```

**Response:** Same as `user.loginUser`

#### `user.autoRegister`

Auto-register a new user if not exists.

**Access:** Protected

**Request:**
```json
{
  "type": "user.autoRegister",
  "openId": "oDF4Ej7EjDLdGzDgc6eoJfEd"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "uid": "user_12345",
    "created": true,
    "account_level": "BASIC"
  }
}
```

#### `user.updateUserProfile`

Update user nickname, avatar, city, etc.

**Access:** Protected

**Request:**
```json
{
  "type": "user.updateUserProfile",
  "nickName": "新名字",
  "avatarUrl": "https://...",
  "city": "Shanghai"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "profile": { ...updated_profile... }
  }
}
```

#### `user.searchUser`

Search users by nickname or openId.

**Access:** Protected

**Request:**
```json
{
  "type": "user.searchUser",
  "query": "张三",
  "limit": 10
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "users": [
      {
        "uid": "user_123",
        "nickName": "张三",
        "avatarUrl": "...",
        "account_level": "TRIAL"
      }
    ]
  }
}
```

#### `user.getReferralCode`

Get user's unique referral code for invites.

**Access:** Protected

**Request:**
```json
{
  "type": "user.getReferralCode"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "code": "REF_ABC123",
    "createdAt": 1717407600000
  }
}
```

#### `user.getUserStats`

Get user's lifetime stats (tactics created, teams, etc.).

**Access:** Protected

**Request:**
```json
{
  "type": "user.getUserStats"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tacticsCreated": 42,
    "teamsCreated": 3,
    "teamsJoined": 8,
    "lastActiveAt": 1717407600000
  }
}
```

#### `user.getTrialStatus`

Check if user's trial is active and days remaining.

**Access:** Protected

**Request:**
```json
{
  "type": "user.getTrialStatus"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "isActive": true,
    "daysRemaining": 14,
    "startedAt": 1717407600000,
    "expiresAt": 1718012400000
  }
}
```

#### `user.activateTrial`

Activate a 30-day free trial (one per account).

**Access:** Protected

**Request:**
```json
{
  "type": "user.activateTrial"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "trial": {
      "isActive": true,
      "daysRemaining": 30,
      "expiresAt": 1719613200000
    }
  }
}
```

#### `user.downgradeTrial`

Manually downgrade trial before expiry (cannot re-activate).

**Access:** Protected

**Request:**
```json
{
  "type": "user.downgradeTrial"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "account_level": "BASIC"
  }
}
```

#### `user.downgradeExpired`

System-triggered when trial expires (cron job).

**Access:** Internal/Cron

#### `user.getAiCredits`

Check remaining AI analysis credits.

**Access:** Protected

**Request:**
```json
{
  "type": "user.getAiCredits"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "creditsAvailable": 5,
    "creditsUsedThisMonth": 3,
    "creditLimit": 10
  }
}
```

#### `user.resolvePhoneCode` (Public)

Verify SMS phone code for account recovery.

**Access:** Public (no JWT)

**Request:**
```json
{
  "type": "user.resolvePhoneCode",
  "phone": "+86 13800138000",
  "code": "123456"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "verified": true,
    "token": "<jwt_for_password_reset>"
  }
}
```

#### `user.markGuideSeen`

Mark onboarding guide as viewed.

**Access:** Protected

**Request:**
```json
{
  "type": "user.markGuideSeen",
  "guideId": "onboarding_v1"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "marked": true }
}
```

---

### Tactic APIs

Create, read, update, and manage tactical boards.

#### `tactic.save`

Create or update a tactic.

**Access:** Protected

**Request:**
```json
{
  "type": "tactic.save",
  "tacticId": "tac_123",
  "name": "5v5 Triangle Attack",
  "description": "Defensive formation...",
  "teamId": "team_456",
  "content": "{...canvas_json...}",
  "tags": ["formation", "defense"],
  "isPublic": false
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tacticId": "tac_123",
    "name": "5v5 Triangle Attack",
    "createdAt": 1717407600000,
    "updatedAt": 1717407600000,
    "version": 2
  }
}
```

#### `tactic.getTactics`

List tactics (my personal or team library).

**Access:** Protected

**Request:**
```json
{
  "type": "tactic.getTactics",
  "scope": "personal",
  "teamId": "team_456",
  "limit": 20,
  "skip": 0
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tactics": [
      {
        "tacticId": "tac_123",
        "name": "5v5 Triangle Attack",
        "description": "...",
        "createdAt": 1717407600000,
        "updatedAt": 1717407600000,
        "author": "user_123"
      }
    ],
    "total": 42
  }
}
```

#### `tactic.getDetail`

Fetch full tactic data including canvas content.

**Access:** Protected

**Request:**
```json
{
  "type": "tactic.getDetail",
  "tacticId": "tac_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tacticId": "tac_123",
    "name": "5v5 Triangle Attack",
    "description": "...",
    "content": "{...full_canvas_json...}",
    "author": "user_123",
    "teamId": "team_456",
    "version": 2,
    "createdAt": 1717407600000,
    "updatedAt": 1717407600000
  }
}
```

#### `tactic.delete`

Delete a tactic (soft delete, preserves history).

**Access:** Protected

**Request:**
```json
{
  "type": "tactic.delete",
  "tacticId": "tac_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### `tactic.move`

Move tactic to a different folder.

**Access:** Protected

**Request:**
```json
{
  "type": "tactic.move",
  "tacticId": "tac_123",
  "folderId": "folder_456"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "folderId": "folder_456" }
}
```

#### `tactic.duplicate`

Create a copy of an existing tactic.

**Access:** Protected

**Request:**
```json
{
  "type": "tactic.duplicate",
  "tacticId": "tac_123",
  "newName": "5v5 Triangle Attack (Copy)"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tacticId": "tac_new_id",
    "name": "5v5 Triangle Attack (Copy)"
  }
}
```

#### `tactic.getShareLink`

Generate a shareable public link for a tactic.

**Access:** Protected

**Request:**
```json
{
  "type": "tactic.getShareLink",
  "tacticId": "tac_123",
  "expiresIn": 86400000
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "shareLink": "https://endzone.app/share/SHARE_TOKEN_ABC",
    "expiresAt": 1717494000000
  }
}
```

#### `tactic.checkQuota`

Check user's tactic storage quota.

**Access:** Protected

**Request:**
```json
{
  "type": "tactic.checkQuota"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "used": 42,
    "limit": 100,
    "account_level": "TRIAL"
  }
}
```

#### `tactic.getSharePreview` (Public)

Get preview of a shared tactic (no auth).

**Access:** Public (no JWT)

**Request:**
```json
{
  "type": "tactic.getSharePreview",
  "shareToken": "SHARE_TOKEN_ABC"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "name": "5v5 Triangle Attack",
    "preview": "{...canvas_thumbnail...}",
    "author": "张三"
  }
}
```

#### `tactic.importFromImage`

Start AI-powered import from screenshot/image.

**Access:** Protected

**Request:**
```json
{
  "type": "tactic.importFromImage",
  "imageUrl": "https://r2.../tactic_screen.png",
  "name": "Imported from Image"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "importJobId": "job_123",
    "status": "processing"
  }
}
```

#### `tactic.importStatus`

Poll for image import completion.

**Access:** Protected

**Request:**
```json
{
  "type": "tactic.importStatus",
  "importJobId": "job_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "status": "completed",
    "tacticId": "tac_123",
    "accuracy": 0.92
  }
}
```

---

### Folder APIs

Organize tactics and analyses into folders.

#### `folder.create`

Create a new folder.

**Access:** Protected

**Request:**
```json
{
  "type": "folder.create",
  "parentId": null,
  "name": "Defensive Formations",
  "scope": "personal"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "folderId": "folder_123",
    "name": "Defensive Formations",
    "createdAt": 1717407600000
  }
}
```

#### `folder.delete`

Delete a folder (cascade or move children).

**Access:** Protected

**Request:**
```json
{
  "type": "folder.delete",
  "folderId": "folder_123",
  "moveChildrenTo": null
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### `folder.rename`

Rename a folder.

**Access:** Protected

**Request:**
```json
{
  "type": "folder.rename",
  "folderId": "folder_123",
  "newName": "Advanced Defensive Formations"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "name": "Advanced Defensive Formations" }
}
```

#### `folder.move`

Move folder to a different parent.

**Access:** Protected

**Request:**
```json
{
  "type": "folder.move",
  "folderId": "folder_123",
  "parentId": "folder_456"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "parentId": "folder_456" }
}
```

---

### Team APIs

Create, manage, and collaborate on teams.

#### `team.create`

Create a new team.

**Access:** Protected (TRIAL+ tier required)

**Request:**
```json
{
  "type": "team.create",
  "name": "Beijing Warriors",
  "city": "Beijing",
  "sport": "basketball",
  "level": "amateur",
  "logoUrl": "https://..."
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "teamId": "team_123",
    "name": "Beijing Warriors",
    "inviteCode": "INVITE_ABC123",
    "createdAt": 1717407600000,
    "owner": "user_456"
  }
}
```

#### `team.update`

Update team info (owner only).

**Access:** Protected

**Request:**
```json
{
  "type": "team.update",
  "teamId": "team_123",
  "name": "Beijing Warriors Pro",
  "city": "Beijing",
  "logoUrl": "https://..."
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "teamId": "team_123",
    "name": "Beijing Warriors Pro"
  }
}
```

#### `team.getInfo`

Get full team details.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getInfo",
  "teamId": "team_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "teamId": "team_123",
    "name": "Beijing Warriors",
    "city": "Beijing",
    "sport": "basketball",
    "level": "amateur",
    "owner": "user_456",
    "memberCount": 15,
    "createdAt": 1717407600000,
    "isOfficial": false
  }
}
```

#### `team.getMyTeams`

List teams user is member of.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getMyTeams"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "teams": [
      {
        "teamId": "team_123",
        "name": "Beijing Warriors",
        "role": "captain",
        "memberCount": 15
      }
    ]
  }
}
```

#### `team.searchTournaments`

Search public tournaments.

**Access:** Protected

**Request:**
```json
{
  "type": "team.searchTournaments",
  "query": "beijing basketball",
  "sport": "basketball",
  "limit": 20
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tournaments": [
      {
        "tournamentId": "tour_123",
        "name": "Beijing Basketball League 2026",
        "sport": "basketball",
        "participants": 32
      }
    ]
  }
}
```

#### `team.applyForOfficial`

Apply for official team status.

**Access:** Protected

**Request:**
```json
{
  "type": "team.applyForOfficial",
  "teamId": "team_123",
  "registrationNumber": "BJ20260001",
  "certUrl": "https://..."
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "applicationId": "app_123",
    "status": "pending_review"
  }
}
```

#### `team.inviteMember`

Invite user to team by UID.

**Access:** Protected (captain+ role)

**Request:**
```json
{
  "type": "team.inviteMember",
  "teamId": "team_123",
  "userId": "user_456",
  "role": "player"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "inviteId": "inv_123",
    "status": "pending"
  }
}
```

#### `team.acceptInvite`

Accept a team invite.

**Access:** Protected

**Request:**
```json
{
  "type": "team.acceptInvite",
  "inviteId": "inv_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "teamId": "team_123",
    "role": "player"
  }
}
```

#### `team.getMembers`

List team members.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getMembers",
  "teamId": "team_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "members": [
      {
        "userId": "user_456",
        "nickName": "张三",
        "role": "captain",
        "jerseyNumber": 23,
        "joinedAt": 1717407600000
      }
    ]
  }
}
```

#### `team.removeMember`

Remove member from team (captain+).

**Access:** Protected

**Request:**
```json
{
  "type": "team.removeMember",
  "teamId": "team_123",
  "userId": "user_456"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "removed": true }
}
```

#### `team.updateMemberRole`

Change member's role (captain+).

**Access:** Protected

**Request:**
```json
{
  "type": "team.updateMemberRole",
  "teamId": "team_123",
  "userId": "user_456",
  "newRole": "coach"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "role": "coach" }
}
```

#### `team.updateJerseyNumber`

Set player's jersey number.

**Access:** Protected

**Request:**
```json
{
  "type": "team.updateJerseyNumber",
  "teamId": "team_123",
  "userId": "user_456",
  "jerseyNumber": 23
}
```

**Response:**
```json
{
  "success": true,
  "data": { "jerseyNumber": 23 }
}
```

#### `team.joinByCode`

Join team using invite code.

**Access:** Protected

**Request:**
```json
{
  "type": "team.joinByCode",
  "code": "INVITE_ABC123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "teamId": "team_123",
    "teamName": "Beijing Warriors",
    "role": "player"
  }
}
```

#### `team.approveJoinRequest`

Approve pending join request (captain+).

**Access:** Protected

**Request:**
```json
{
  "type": "team.approveJoinRequest",
  "teamId": "team_123",
  "requestId": "req_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "approved": true }
}
```

#### `team.rejectJoinRequest`

Reject join request (captain+).

**Access:** Protected

**Request:**
```json
{
  "type": "team.rejectJoinRequest",
  "teamId": "team_123",
  "requestId": "req_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "rejected": true }
}
```

#### `team.requestDissolve`

Initiate team dissolution (owner only).

**Access:** Protected

**Request:**
```json
{
  "type": "team.requestDissolve",
  "teamId": "team_123",
  "reason": "Team disbanded"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "dissolutionId": "diss_123",
    "status": "pending_confirmation",
    "confirmDeadline": 1717494000000
  }
}
```

#### `team.revokeDissolve`

Cancel dissolution before deadline.

**Access:** Protected

**Request:**
```json
{
  "type": "team.revokeDissolve",
  "dissolutionId": "diss_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "revoked": true }
}
```

#### `team.confirmDissolve`

Confirm dissolution (owner must re-confirm).

**Access:** Protected

**Request:**
```json
{
  "type": "team.confirmDissolve",
  "dissolutionId": "diss_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "status": "dissolution_approved",
    "executeAt": 1717494000000
  }
}
```

#### `team.executeDissolve`

Finalize dissolution (system-triggered after deadline).

**Access:** Internal/Cron

#### `team.dailyMaintenance` (Public)

Daily team maintenance cron job (cleanup, notifications).

**Access:** Public (cron-triggered)

---

### Team Extensions

#### Notices

#### `team.addNotice`

Post team announcement.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.addNotice",
  "teamId": "team_123",
  "title": "Training Next Sunday",
  "content": "All players must attend...",
  "priority": "high"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "noticeId": "notice_123",
    "createdAt": 1717407600000
  }
}
```

#### `team.getNotices`

List team notices.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getNotices",
  "teamId": "team_123",
  "limit": 10
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "notices": [
      {
        "noticeId": "notice_123",
        "title": "Training Next Sunday",
        "content": "...",
        "priority": "high",
        "createdAt": 1717407600000
      }
    ]
  }
}
```

#### `team.deleteNotice`

Delete a notice.

**Access:** Protected (author or captain+)

**Request:**
```json
{
  "type": "team.deleteNotice",
  "noticeId": "notice_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### Discussions

#### `team.addDiscussion`

Start a team discussion thread.

**Access:** Protected

**Request:**
```json
{
  "type": "team.addDiscussion",
  "teamId": "team_123",
  "title": "Best 5v5 Formation?",
  "content": "What formation works best..."
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "discussionId": "disc_123",
    "createdAt": 1717407600000
  }
}
```

#### `team.getDiscussions`

List team discussions.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getDiscussions",
  "teamId": "team_123",
  "limit": 20
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "discussions": [
      {
        "discussionId": "disc_123",
        "title": "Best 5v5 Formation?",
        "author": "user_456",
        "replyCount": 8,
        "createdAt": 1717407600000
      }
    ]
  }
}
```

#### `team.deleteDiscussion`

Delete a discussion thread.

**Access:** Protected (author or captain+)

**Request:**
```json
{
  "type": "team.deleteDiscussion",
  "discussionId": "disc_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### Team Library & Tactic Comments

#### `team.submitTactic`

Submit tactic to team library (from personal).

**Access:** Protected

**Request:**
```json
{
  "type": "team.submitTactic",
  "teamId": "team_123",
  "tacticId": "tac_456",
  "comment": "New defensive formation"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "submissionId": "sub_123",
    "status": "pending_review"
  }
}
```

#### `team.auditTactic`

Approve or reject tactic submission (captain+).

**Access:** Protected

**Request:**
```json
{
  "type": "team.auditTactic",
  "submissionId": "sub_123",
  "approved": true,
  "feedback": "Great formation!"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tacticId": "tac_456",
    "status": "approved"
  }
}
```

#### `team.getLibrary`

List team tactics library.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getLibrary",
  "teamId": "team_123",
  "limit": 20
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tactics": [
      {
        "tacticId": "tac_456",
        "name": "5v5 Triangle",
        "author": "user_456",
        "submittedAt": 1717407600000,
        "approved": true
      }
    ]
  }
}
```

#### `team.revokeTactic`

Remove tactic from team library.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.revokeTactic",
  "teamId": "team_123",
  "tacticId": "tac_456"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "revoked": true }
}
```

#### Team Folders

#### `team.createFolder`

Create folder in team library.

**Access:** Protected

**Request:**
```json
{
  "type": "team.createFolder",
  "teamId": "team_123",
  "parentId": null,
  "name": "Defensive Formations"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "folderId": "folder_123",
    "name": "Defensive Formations"
  }
}
```

#### `team.getFolders`

List team library folders.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getFolders",
  "teamId": "team_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "folders": [
      {
        "folderId": "folder_123",
        "name": "Defensive Formations",
        "tacticCount": 5
      }
    ]
  }
}
```

#### `team.renameFolder`

Rename team folder.

**Access:** Protected

**Request:**
```json
{
  "type": "team.renameFolder",
  "folderId": "folder_123",
  "newName": "Advanced Defense"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "name": "Advanced Defense" }
}
```

#### `team.deleteFolder`

Delete team folder.

**Access:** Protected

**Request:**
```json
{
  "type": "team.deleteFolder",
  "folderId": "folder_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### `team.moveTactic`

Move tactic within team library.

**Access:** Protected

**Request:**
```json
{
  "type": "team.moveTactic",
  "tacticId": "tac_456",
  "folderId": "folder_789"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "folderId": "folder_789" }
}
```

#### Tactic Comments

#### `team.addTacticComment`

Add comment to team tactic.

**Access:** Protected

**Request:**
```json
{
  "type": "team.addTacticComment",
  "tacticId": "tac_456",
  "comment": "Excellent positioning here!"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "commentId": "comm_123",
    "createdAt": 1717407600000
  }
}
```

#### `team.getTacticComments`

List comments on a tactic.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getTacticComments",
  "tacticId": "tac_456"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "comments": [
      {
        "commentId": "comm_123",
        "author": "user_456",
        "comment": "Excellent positioning!",
        "createdAt": 1717407600000
      }
    ]
  }
}
```

#### `team.deleteTacticComment`

Delete a comment.

**Access:** Protected (author or captain+)

**Request:**
```json
{
  "type": "team.deleteTacticComment",
  "commentId": "comm_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

---

### Training APIs

Manage team training sessions and attendance.

#### `team.createTraining`

Schedule a training session.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.createTraining",
  "teamId": "team_123",
  "name": "Morning Practice",
  "date": "2026-06-05",
  "startTime": "09:00",
  "endTime": "11:00",
  "location": "Sports Center Court 1",
  "notes": "Bring water bottle"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "trainingId": "train_123",
    "createdAt": 1717407600000
  }
}
```

#### `team.getTrainings`

List team trainings.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getTrainings",
  "teamId": "team_123",
  "fromDate": "2026-06-01",
  "toDate": "2026-06-30"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "trainings": [
      {
        "trainingId": "train_123",
        "name": "Morning Practice",
        "date": "2026-06-05",
        "startTime": "09:00",
        "attendeeCount": 12,
        "status": "upcoming"
      }
    ]
  }
}
```

#### `team.updateTrainingAttendance`

Batch update attendance for training.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.updateTrainingAttendance",
  "trainingId": "train_123",
  "attendance": [
    { "userId": "user_456", "status": "present" },
    { "userId": "user_789", "status": "absent" }
  ]
}
```

**Response:**
```json
{
  "success": true,
  "data": { "updated": 2 }
}
```

#### `team.markAttendance`

User marks own attendance.

**Access:** Protected

**Request:**
```json
{
  "type": "team.markAttendance",
  "trainingId": "train_123",
  "status": "present"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "status": "present" }
}
```

#### `team.getTrainingDetail`

Get full training details and attendance.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getTrainingDetail",
  "trainingId": "train_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "trainingId": "train_123",
    "name": "Morning Practice",
    "date": "2026-06-05",
    "startTime": "09:00",
    "endTime": "11:00",
    "location": "Sports Center",
    "attendance": [
      {
        "userId": "user_456",
        "nickName": "张三",
        "status": "present"
      }
    ],
    "attendanceRate": 0.8
  }
}
```

#### `team.updateTraining`

Update training details.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.updateTraining",
  "trainingId": "train_123",
  "name": "Morning Practice",
  "date": "2026-06-05",
  "startTime": "10:00",
  "endTime": "12:00",
  "location": "New Court"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "trainingId": "train_123" }
}
```

#### `team.deleteTraining`

Cancel training session.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.deleteTraining",
  "trainingId": "train_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### `team.getTrainingForShare`

Get shareable training record (for team display).

**Access:** Protected

**Request:**
```json
{
  "type": "team.getTrainingForShare",
  "trainingId": "train_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "trainingId": "train_123",
    "name": "Morning Practice",
    "date": "2026-06-05",
    "teamName": "Beijing Warriors",
    "attendance": [...]
  }
}
```

---

### Tournament APIs

Manage team tournaments and matches.

#### `team.createTournament`

Create a new tournament.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.createTournament",
  "teamId": "team_123",
  "name": "Beijing Basketball League 2026",
  "startDate": "2026-06-15",
  "endDate": "2026-08-30",
  "format": "round-robin",
  "maxTeams": 32,
  "sport": "basketball"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tournamentId": "tour_123",
    "name": "Beijing Basketball League 2026",
    "createdAt": 1717407600000
  }
}
```

#### `team.getTournaments`

List team's tournaments.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getTournaments",
  "teamId": "team_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tournaments": [
      {
        "tournamentId": "tour_123",
        "name": "Beijing Basketball League",
        "status": "ongoing",
        "teamCount": 16
      }
    ]
  }
}
```

#### `team.getPublicTournaments` (Public)

List public tournaments (no auth).

**Access:** Public (no JWT)

**Request:**
```json
{
  "type": "team.getPublicTournaments",
  "sport": "basketball",
  "city": "Beijing"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tournaments": [
      {
        "tournamentId": "tour_123",
        "name": "Beijing Basketball League",
        "participants": 16
      }
    ]
  }
}
```

#### `team.updateTournament`

Update tournament details (owner+).

**Access:** Protected

**Request:**
```json
{
  "type": "team.updateTournament",
  "tournamentId": "tour_123",
  "name": "Beijing League 2026 Finals",
  "endDate": "2026-08-31"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "tournamentId": "tour_123" }
}
```

#### `team.deleteTournament`

Delete tournament (owner+).

**Access:** Protected

**Request:**
```json
{
  "type": "team.deleteTournament",
  "tournamentId": "tour_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### `team.joinTournament`

Register team for tournament.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.joinTournament",
  "tournamentId": "tour_123",
  "teamId": "team_456"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "registrationId": "reg_123",
    "status": "registered"
  }
}
```

#### `team.leaveTournament`

Withdraw team from tournament.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.leaveTournament",
  "tournamentId": "tour_123",
  "teamId": "team_456"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "withdrawn": true }
}
```

#### `team.swapGameSides`

Change which side (home/away) team plays.

**Access:** Protected

**Request:**
```json
{
  "type": "team.swapGameSides",
  "gameId": "game_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "homeTeam": "team_789",
    "awayTeam": "team_456"
  }
}
```

#### `team.confirmGame`

Confirm game result (both captains).

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.confirmGame",
  "gameId": "game_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "gameId": "game_123",
    "status": "confirmed"
  }
}
```

#### `team.getGamePlayerStats`

Get player statistics for a game.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getGamePlayerStats",
  "gameId": "game_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "stats": [
      {
        "userId": "user_456",
        "jerseyNumber": 23,
        "points": 18,
        "assists": 5,
        "rebounds": 7
      }
    ]
  }
}
```

#### `team.updateGamePlayerStatus`

Mark player as present, injured, etc.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.updateGamePlayerStatus",
  "gameId": "game_123",
  "userId": "user_456",
  "status": "playing"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "status": "playing" }
}
```

---

### Game APIs

Manage individual games within tournaments.

#### `team.createGame`

Create a new game entry.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.createGame",
  "tournamentId": "tour_123",
  "homeTeamId": "team_456",
  "awayTeamId": "team_789",
  "scheduledAt": "2026-06-15T18:00:00Z"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "gameId": "game_123",
    "createdAt": 1717407600000
  }
}
```

#### `team.getGames`

List games in tournament.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getGames",
  "tournamentId": "tour_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "games": [
      {
        "gameId": "game_123",
        "homeTeam": { "teamId": "team_456", "name": "Warriors" },
        "awayTeam": { "teamId": "team_789", "name": "Tigers" },
        "homeScore": 88,
        "awayScore": 72,
        "status": "completed"
      }
    ]
  }
}
```

#### `team.updateGameStatus`

Update game status (scheduled, ongoing, completed).

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.updateGameStatus",
  "gameId": "game_123",
  "status": "ongoing"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "status": "ongoing" }
}
```

#### `team.updateGameScore`

Update game final score.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.updateGameScore",
  "gameId": "game_123",
  "homeScore": 88,
  "awayScore": 72
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "homeScore": 88,
    "awayScore": 72
  }
}
```

#### `team.deleteGame`

Delete game record.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.deleteGame",
  "gameId": "game_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### `team.updateGameInfo`

Update game time, location, etc.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.updateGameInfo",
  "gameId": "game_123",
  "scheduledAt": "2026-06-15T19:00:00Z",
  "location": "Beijing Sports Center"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "gameId": "game_123" }
}
```

#### `team.updateGamePossession`

Track possession (ball control) during game.

**Access:** Protected (coach/captain)

**Request:**
```json
{
  "type": "team.updateGamePossession",
  "gameId": "game_123",
  "homeTeamPossession": 0.45,
  "awayTeamPossession": 0.55
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "homeTeamPossession": 0.45,
    "awayTeamPossession": 0.55
  }
}
```

---

### Team Templates

Pre-built team configurations.

#### `team.createTemplate`

Create team template (roster, roles, setup).

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.createTemplate",
  "teamId": "team_123",
  "name": "Standard 5v5 Setup",
  "sport": "basketball",
  "positions": {
    "PG": "user_1",
    "SG": "user_2",
    "SF": "user_3",
    "PF": "user_4",
    "C": "user_5"
  }
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "templateId": "tmpl_123",
    "name": "Standard 5v5 Setup"
  }
}
```

#### `team.getTemplates`

List team templates.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getTemplates",
  "teamId": "team_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "templates": [
      {
        "templateId": "tmpl_123",
        "name": "Standard 5v5 Setup",
        "createdAt": 1717407600000
      }
    ]
  }
}
```

#### `team.getTemplateDetail`

Get template details with full roster.

**Access:** Protected

**Request:**
```json
{
  "type": "team.getTemplateDetail",
  "templateId": "tmpl_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "templateId": "tmpl_123",
    "name": "Standard 5v5 Setup",
    "positions": { "PG": {...}, "SG": {...}, ... }
  }
}
```

#### `team.updateTemplate`

Modify template.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.updateTemplate",
  "templateId": "tmpl_123",
  "name": "Aggressive 5v5",
  "positions": { "PG": "user_new", ... }
}
```

**Response:**
```json
{
  "success": true,
  "data": { "templateId": "tmpl_123" }
}
```

#### `team.deleteTemplate`

Delete template.

**Access:** Protected (captain+)

**Request:**
```json
{
  "type": "team.deleteTemplate",
  "templateId": "tmpl_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

---

### Public Library APIs

Share tactics with community.

#### `public.getFolders`

List public library folders (trending, new, featured).

**Access:** Protected

**Request:**
```json
{
  "type": "public.getFolders"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "folders": [
      {
        "folderId": "pub_folder_1",
        "name": "Trending Tactics",
        "tacticCount": 256,
        "downloads": 12500
      }
    ]
  }
}
```

#### `public.submitTactic`

Submit personal tactic to public library.

**Access:** Protected

**Request:**
```json
{
  "type": "public.submitTactic",
  "tacticId": "tac_123",
  "category": "defense",
  "tags": ["formation", "basketball"],
  "description": "Effective defensive formation..."
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "publicTacticId": "pub_tac_123",
    "status": "pending_review"
  }
}
```

#### `public.getLibrary`

Browse public tactics.

**Access:** Protected

**Request:**
```json
{
  "type": "public.getLibrary",
  "category": "defense",
  "sort": "downloads",
  "limit": 20
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tactics": [
      {
        "publicTacticId": "pub_tac_123",
        "name": "5v5 Triangle Defense",
        "author": "user_456",
        "downloads": 2500,
        "rating": 4.8
      }
    ]
  }
}
```

#### `public.revokeTactic`

Remove tactic from public library (author only).

**Access:** Protected

**Request:**
```json
{
  "type": "public.revokeTactic",
  "publicTacticId": "pub_tac_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "revoked": true }
}
```

---

### Message APIs

In-app messaging and notifications.

#### `message.send`

Send message to user or team.

**Access:** Protected

**Request:**
```json
{
  "type": "message.send",
  "recipientId": "user_456",
  "subject": "Invitation",
  "body": "Join our team!",
  "actionUrl": "/team/team_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "messageId": "msg_123",
    "createdAt": 1717407600000
  }
}
```

#### `message.getMessages`

Fetch user's messages (inbox).

**Access:** Protected

**Request:**
```json
{
  "type": "message.getMessages",
  "limit": 20,
  "unreadOnly": false
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "messages": [
      {
        "messageId": "msg_123",
        "from": "user_456",
        "subject": "Invitation",
        "body": "Join our team!",
        "read": false,
        "createdAt": 1717407600000
      }
    ]
  }
}
```

#### `message.handleAction`

Mark message as read or delete.

**Access:** Protected

**Request:**
```json
{
  "type": "message.handleAction",
  "messageId": "msg_123",
  "action": "read"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "action": "read" }
}
```

---

### Feedback APIs

User-submitted feedback and bug reports.

#### `feedback.submit`

Submit app feedback or bug report.

**Access:** Protected

**Request:**
```json
{
  "type": "feedback.submit",
  "type_of_feedback": "bug",
  "title": "Canvas freezes on large tactic",
  "description": "When loading tactics with 100+ elements...",
  "screenshots": ["url_1", "url_2"]
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "feedbackId": "fb_123",
    "createdAt": 1717407600000
  }
}
```

#### `feedback.getMyList`

Get user's submitted feedback.

**Access:** Protected

**Request:**
```json
{
  "type": "feedback.getMyList"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "feedback": [
      {
        "feedbackId": "fb_123",
        "title": "Canvas freezes",
        "status": "acknowledged",
        "createdAt": 1717407600000
      }
    ]
  }
}
```

---

### AI Analysis APIs (V4)

AI-powered tactic analysis and insights.

#### `ai.v4.submitAnalysis`

Submit tactic for AI analysis.

**Access:** Protected (CLUB tier)

**Request:**
```json
{
  "type": "ai.v4.submitAnalysis",
  "tacticId": "tac_123",
  "analysisType": "positioning",
  "focusAreas": ["spacing", "timing"]
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "analysisId": "ai_123",
    "status": "queued",
    "estimatedTime": 120
  }
}
```

#### `ai.v4.getAnalysisList`

List AI analyses for user.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.getAnalysisList",
  "limit": 10
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "analyses": [
      {
        "analysisId": "ai_123",
        "tacticName": "5v5 Defense",
        "status": "completed",
        "createdAt": 1717407600000
      }
    ]
  }
}
```

#### `ai.v4.getAnalysisDetail`

Get full AI analysis report.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.getAnalysisDetail",
  "analysisId": "ai_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "analysisId": "ai_123",
    "tacticId": "tac_123",
    "report": {
      "positioning": {
        "score": 8.5,
        "feedback": "Good spacing between players...",
        "suggestions": ["Adjust corner positions..."]
      },
      "timing": {
        "score": 7.8,
        "feedback": "Timing could be improved..."
      }
    }
  }
}
```

#### `ai.v4.deleteAnalysis`

Delete an analysis.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.deleteAnalysis",
  "analysisId": "ai_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### `ai.v4.createFolder`

Create folder for analyses.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.createFolder",
  "parentId": null,
  "name": "Defensive Analysis"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "folderId": "ai_folder_123",
    "name": "Defensive Analysis"
  }
}
```

#### `ai.v4.getFolders`

List AI analysis folders.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.getFolders"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "folders": [
      {
        "folderId": "ai_folder_123",
        "name": "Defensive Analysis",
        "analysisCount": 8
      }
    ]
  }
}
```

#### `ai.v4.deleteFolder`

Delete analysis folder.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.deleteFolder",
  "folderId": "ai_folder_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### `ai.v4.moveAnalysis`

Move analysis to folder.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.moveAnalysis",
  "analysisId": "ai_123",
  "folderId": "ai_folder_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "folderId": "ai_folder_123" }
}
```

#### `ai.v4.moveFolder`

Move folder to different parent.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.moveFolder",
  "folderId": "ai_folder_123",
  "parentId": "ai_folder_456"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "parentId": "ai_folder_456" }
}
```

#### `ai.v4.updateAnalysis`

Update analysis metadata.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.updateAnalysis",
  "analysisId": "ai_123",
  "notes": "Updated with latest feedback"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "analysisId": "ai_123" }
}
```

#### `ai.v4.savePendingAnalysis`

Save draft analysis before processing.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.savePendingAnalysis",
  "tacticId": "tac_123",
  "config": { "analysisType": "positioning" }
}
```

**Response:**
```json
{
  "success": true,
  "data": { "draftId": "draft_123" }
}
```

#### `ai.v4.startAnalysis`

Start AI processing on draft/pending analysis.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.v4.startAnalysis",
  "draftId": "draft_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "analysisId": "ai_123",
    "status": "processing"
  }
}
```

---

### AI Clip Classification

Tournament HUD video clip analysis.

#### `ai.clip.submit`

Submit game clip for AI classification.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.clip.submit",
  "gameId": "game_123",
  "videoUrl": "https://r2.../clip.mp4",
  "timestamp": "00:15:30",
  "eventType": "scoring_attempt"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "clipId": "clip_123",
    "status": "processing"
  }
}
```

#### `ai.clip.getForGame`

Get all classified clips for a game.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.clip.getForGame",
  "gameId": "game_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "clips": [
      {
        "clipId": "clip_123",
        "timestamp": "00:15:30",
        "classification": "fast_break",
        "confidence": 0.94
      }
    ]
  }
}
```

#### `ai.clip.getPublicForGame`

Get public clips for a game (shareable).

**Access:** Protected

**Request:**
```json
{
  "type": "ai.clip.getPublicForGame",
  "gameId": "game_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "clips": [
      {
        "clipId": "clip_123",
        "publicUrl": "https://endzone.app/clip/PUBLIC_CLIP_ID",
        "classification": "fast_break"
      }
    ]
  }
}
```

#### `ai.clip.getPlayUrl`

Get streaming URL for clip.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.clip.getPlayUrl",
  "clipId": "clip_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "playUrl": "https://r2.../clip_123.mp4",
    "expiresAt": 1717494000000
  }
}
```

#### `ai.clip.deleteClip`

Delete a clip.

**Access:** Protected

**Request:**
```json
{
  "type": "ai.clip.deleteClip",
  "clipId": "clip_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deleted": true }
}
```

#### `ai.clip.delete`

Batch delete all clips for a tournament.

**Access:** Protected (tournament owner)

**Request:**
```json
{
  "type": "ai.clip.delete",
  "tournamentId": "tour_123"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "deletedCount": 45 }
}
```

---

### Activity & Stats APIs

Track user and team activity.

#### `activity.logBatch`

Batch log user activity events (internal).

**Access:** Protected

**Request:**
```json
{
  "type": "activity.logBatch",
  "events": [
    {
      "eventType": "tactic_created",
      "tacticId": "tac_123",
      "timestamp": 1717407600000
    }
  ]
}
```

**Response:**
```json
{
  "success": true,
  "data": { "logged": 1 }
}
```

#### `stats.generateDaily` (Public)

Cron job to generate daily platform stats.

**Access:** Public (cron-triggered)

---

### Admin APIs

Administrative and system operations.

#### `admin.movePublicTactic`

Move tactic in public library (admin).

**Access:** Protected (admin only)

**Request:**
```json
{
  "type": "admin.movePublicTactic",
  "publicTacticId": "pub_tac_123",
  "newFolderId": "pub_folder_456"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "newFolderId": "pub_folder_456" }
}
```

#### `admin.getUsersCount`

Get total registered users count.

**Access:** Protected (admin only)

**Request:**
```json
{
  "type": "admin.getUsersCount"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "totalUsers": 12450 }
}
```

#### `admin.getAllUsers`

List all users (paginated).

**Access:** Protected (admin only)

**Request:**
```json
{
  "type": "admin.getAllUsers",
  "limit": 100,
  "skip": 0
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "users": [
      {
        "uid": "user_123",
        "nickName": "张三",
        "account_level": "TRIAL",
        "createdAt": 1717407600000
      }
    ],
    "total": 12450
  }
}
```

#### `admin.checkAdminStatus`

Check if user is admin.

**Access:** Protected

**Request:**
```json
{
  "type": "admin.checkAdminStatus"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "isAdmin": false }
}
```

#### `admin.auditPublicTactic`

Approve or reject public tactic submission.

**Access:** Protected (admin only)

**Request:**
```json
{
  "type": "admin.auditPublicTactic",
  "publicTacticId": "pub_tac_123",
  "approved": true
}
```

**Response:**
```json
{
  "success": true,
  "data": { "approved": true }
}
```

#### `admin.getLatestAd`

Fetch latest ad config (for banner display).

**Access:** Public (no JWT)

**Request:**
```json
{
  "type": "admin.getLatestAd"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "adId": "ad_123",
    "imageUrl": "https://...",
    "landingUrl": "https://...",
    "startDate": "2026-06-01",
    "endDate": "2026-06-30"
  }
}
```

#### `admin.trackAdEvent`

Track ad click/impression.

**Access:** Protected

**Request:**
```json
{
  "type": "admin.trackAdEvent",
  "adId": "ad_123",
  "eventType": "click"
}
```

**Response:**
```json
{
  "success": true,
  "data": { "tracked": true }
}
```

#### `admin.managePublicFolder`

Create/update public library folders.

**Access:** Protected (admin only)

**Request:**
```json
{
  "type": "admin.managePublicFolder",
  "action": "create",
  "name": "Featured Tactics",
  "description": "Hand-picked strategies..."
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "folderId": "pub_folder_789",
    "name": "Featured Tactics"
  }
}
```

#### `admin.getSystemConfig` (Public)

Fetch system configuration (version, features, etc.).

**Access:** Public (no JWT)

**Request:**
```json
{
  "type": "admin.getSystemConfig"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "appVersion": "1.0.0",
    "minVersion": "0.9.0",
    "features": {
      "aiAnalysis": true,
      "tournaments": true,
      "training": true
    },
    "maintenanceMode": false
  }
}
```

#### `admin.updateSystemConfig`

Update system-wide settings.

**Access:** Protected (admin only)

**Request:**
```json
{
  "type": "admin.updateSystemConfig",
  "appVersion": "1.0.1",
  "maintenanceMode": false
}
```

**Response:**
```json
{
  "success": true,
  "data": { "appVersion": "1.0.1" }
}
```

#### `admin.migrateStoragePaths`

Migrate file storage paths (maintenance).

**Access:** Protected (admin only)

**Request:**
```json
{
  "type": "admin.migrateStoragePaths",
  "fromPrefix": "avatars_old",
  "toPrefix": "avatars"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "migratedCount": 2500,
    "failedCount": 0
  }
}
```

---

### Sync APIs

Data synchronization for offline support.

#### `sync.pull`

Pull data for offline sync.

**Access:** Protected

**Request:**
```json
{
  "type": "sync.pull",
  "lastSync": 1717407600000,
  "scope": "personal"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "tactics": [...],
    "teams": [...],
    "trainings": [...],
    "timestamp": 1717494000000
  }
}
```

---

### Subscription & Billing APIs

Manage subscriptions and payments.

#### `subscription.listPlans` (Public)

List available subscription plans.

**Access:** Public (no JWT)

**Request:**
```json
{
  "type": "subscription.listPlans"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "plans": [
      {
        "planId": "plan_trial",
        "name": "Trial",
        "durationDays": 30,
        "price": 0,
        "features": [...]
      },
      {
        "planId": "plan_team",
        "name": "Team",
        "durationDays": 365,
        "price": 99,
        "currency": "USD",
        "features": [...]
      }
    ]
  }
}
```

#### `subscription.createOrder`

Create payment order for subscription.

**Access:** Protected

**Request:**
```json
{
  "type": "subscription.createOrder",
  "planId": "plan_team",
  "paymentMethod": "wechat"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "orderId": "order_123",
    "paymentUrl": "weixin://wxpay/bizpayurl...",
    "expiresAt": 1717494000000
  }
}
```

#### `subscription.createEntrustOrder`

Create auto-renewal order (entrust authorization).

**Access:** Protected

**Request:**
```json
{
  "type": "subscription.createEntrustOrder",
  "planId": "plan_team",
  "paymentMethod": "wechat"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "enstrustId": "entrust_123",
    "status": "pending_auth"
  }
}
```

#### `subscription.getUserSubscription`

Get user's current subscription.

**Access:** Protected

**Request:**
```json
{
  "type": "subscription.getUserSubscription"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "subscriptionId": "sub_123",
    "planId": "plan_team",
    "status": "active",
    "expiresAt": 1719184400000,
    "autoRenew": true
  }
}
```

#### `subscription.processAutoRenewals`

Process monthly auto-renewals (cron job).

**Access:** Internal/Cron

---

### Cron Jobs & Maintenance

#### `cron.downgradeExpiredTrials`

Downgrade expired trial users to BASIC (cron).

**Access:** Internal/Cron

#### `cron.healthCheck`

System health check and diagnostics (cron).

**Access:** Internal/Cron

---

## Error Handling

All errors follow the unified envelope format:

```json
{
  "success": false,
  "data": null,
  "errCode": "ERROR_CODE",
  "errMsg": "Human-readable error message"
}
```

### Common Error Codes

| Error Code | HTTP Status | Meaning |
|------------|-------------|---------|
| `MISSING_BEARER_TOKEN` | 401 | Authorization header missing |
| `INVALID_AUTH_TOKEN` | 401 | JWT verification failed |
| `TOKEN_EXPIRED` | 401 | JWT token past expiration |
| `INSUFFICIENT_PERMISSIONS` | 403 | User tier doesn't support action |
| `UNKNOWN_ACTION` | 400 | Action type not found in routeMap |
| `INVALID_ROUTE` | 500 | Controller method missing |
| `SYSTEM_ERROR` | 500 | Uncaught exception in handler |
| `MISSING_PARAMETER` | 400 | Required field missing from request |
| `INVALID_PARAMETER` | 400 | Parameter value out of range |
| `NOT_FOUND` | 404 | Resource not found |
| `CONFLICT` | 409 | Resource already exists |
| `QUOTA_EXCEEDED` | 429 | Storage or API rate limit exceeded |

---

## Performance Metrics

### Baseline Performance (M1 Paid Plan)

| Metric | Value | Note |
|--------|-------|------|
| **Average Response Time** | 50–100ms | Steady state, warm cache |
| **P95 Response Time** | 150–170ms | Tail latencies, under budget |
| **P99 Response Time** | 200–250ms | Edge cases, still within limits |
| **Cold Start** | 694ms | First request after worker wake |
| **CPU Budget** | 30ms | M1 Paid allowance (10ms base + 20ms overage) |
| **Request Throughput** | ~100 req/s | Measured capacity per worker |
| **Availability** | 99.9%+ | Cloudflare uptime guarantee |

### Database Performance

| Operation | Latency | Notes |
|-----------|---------|-------|
| **Single Document Lookup** | 5–10ms | Indexed query |
| **Batch User Insert** | 20–50ms | 10–100 documents |
| **Complex Aggregation** | 50–200ms | Multi-stage pipeline |
| **Index Scan** | 10–30ms | Covered query |

### R2 Storage Performance

| Operation | Latency | Notes |
|-----------|---------|-------|
| **Upload 1MB File** | 200–500ms | Direct R2 binding |
| **Download 1MB File** | 100–300ms | Edge cache hit |
| **List Objects** | 50–100ms | Prefix query |

---

## Rate Limiting & Quotas

### API Rate Limits

| Tier | Requests/Min | Burst | Endpoint |
|------|-------------|-------|----------|
| **BASIC** | 60 | 10 | All protected endpoints |
| **TRIAL** | 180 | 30 | All protected endpoints |
| **TEAM** | 600 | 100 | All protected endpoints |
| **CLUB** | 1200 | 200 | All protected endpoints + AI |

### Storage Quotas

| Tier | Tactics | Teams | Storage | Training Records |
|------|---------|-------|---------|------------------|
| **BASIC** | 5 | 0 | 50MB | N/A |
| **TRIAL** | 50 | 1 | 500MB | 100 |
| **TEAM** | Unlimited | Unlimited | 5GB | Unlimited |
| **CLUB** | Unlimited | Unlimited | 50GB | Unlimited |

### AI Analysis Quotas

| Tier | Analyses/Month | Concurrency |
|------|---|---|
| **CLUB** | 30 | 3 |
| **Overage** | $1.99/analysis | 1 |

---

## Additional Resources

- **SDK & Client Libraries:** Available for iOS (Swift), JavaScript/TypeScript, Python
- **Webhook Events:** Subscribe to team.created, tactic.shared, training.upcoming
- **WebSocket Support:** Real-time game updates via `/ws/game/{gameId}`
- **GraphQL Alternative:** Read-only GraphQL endpoint at `/graphql` (query-only, no mutations)

---

**Document Approved:** 2026-06-03  
**Next Review:** 2026-09-03  
**Maintainer:** Platform Engineering Team  
**Contact:** api-support@endzone.app
