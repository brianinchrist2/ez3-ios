/**
 * File Name: index.js
 * File Path: cloudfunctions/endzoneFunctions/index.js
 * Version: v 8.1.0
 * Version Notes:
 * 1. [Refactor] Replaced switch statement with route mapping table.
 * 2. [Feature] Simplified dispatcher with unified middleware (Logging, Perf, Error Guard).
 * 3. [Cleanup] Removed legacy route mapping and maintenance references.
 */
const { cloud } = require('./utils/db');
const { getOpenId } = require('./utils/helpers');

const userCtrl = require('./controllers/user');
const userAppleCtrl = require('./controllers/user-apple');
const tacticCtrl = require('./controllers/tactic');
const folderCtrl = require('./controllers/folder');
const messageCtrl = require('./controllers/message');
const publicCtrl = require('./controllers/public');
const adminCtrl = require('./controllers/admin');
const teamCtrl = require('./controllers/team');
const activityCtrl = require('./controllers/activity');
const statsCtrl = require('./controllers/stats');
const ai2Ctrl = require('./controllers/ai2');
const storageCtrl = require('./controllers/storage/index');
const syncCtrl = require('./controllers/sync');
const cronCtrl = require('./controllers/cron');
const feedbackCtrl = require('./controllers/feedback');
const clipAnalysisCtrl = require('./controllers/clip-analysis');

// Subscription / Payment module
const planService   = require('./modules/subscription/services/PlanService');
const orderService  = require('./modules/subscription/services/OrderService');
const subService    = require('./modules/subscription/services/SubscriptionService');

// Initialize subscription module so runtime.db is available for domain queries
const subscriptionModule = require('./modules/subscription');
const { db: _dbForSub } = require('./utils/db');
subscriptionModule.init({ db: _dbForSub });

// Route mapping table: maps action names to [controller, methodName]
const routeMap = {
  // Storage routes (Direct R2 Upload + Cloud Hosting Token Upload)
  'storage.getUploadUrl': [storageCtrl, 'getUploadUrl'],
  'storage.getUploadToken': [storageCtrl, 'getUploadToken'],

  // Admin routes
  'admin.movePublicTactic': [adminCtrl, 'movePublicTactic'],
  'admin.getUsersCount': [adminCtrl, 'getUsersCount'],
  'admin.getAllUsers': [adminCtrl, 'getAllUsers'],
  'admin.checkAdminStatus': [adminCtrl, 'checkAdminStatus'],
  'admin.auditPublicTactic': [adminCtrl, 'auditPublicTactic'],
  'admin.getLatestAd': [adminCtrl, 'getLatestAd'],
  'admin.trackAdEvent': [adminCtrl, 'trackAdEvent'],
  'admin.managePublicFolder': [adminCtrl, 'managePublicFolder'],
  'admin.getSystemConfig': [adminCtrl, 'getSystemConfig'],
  'admin.updateSystemConfig': [adminCtrl, 'updateSystemConfig'],
  'admin.migrateStoragePaths': [adminCtrl, 'migrateStoragePaths'],

  // User routes
  'user.getOpenId': [{ getOpenId }, 'getOpenId'],
  'user.loginUser': [userCtrl, 'loginUser'],
  'user.loginWithApple': [userAppleCtrl, 'loginWithApple'],
  'user.autoRegister': [userCtrl, 'autoRegister'],
  'user.updateUserProfile': [userCtrl, 'updateUserProfile'],
  'user.searchUser': [userCtrl, 'searchUser'],
  'user.getReferralCode': [userCtrl, 'getReferralCode'],
  'user.getUserStats': [userCtrl, 'getUserStats'],
  'user.getTrialStatus': [userCtrl, 'getTrialStatus'],
  'user.activateTrial': [userCtrl, 'activateTrial'],
  'user.downgradeTrial': [userCtrl, 'downgradeTrial'],
  'user.downgradeExpired': [userCtrl, 'downgradeExpired'],
  'user.getAiCredits': [userCtrl, 'getAiCredits'],
  'user.resolvePhoneCode': [userCtrl, 'resolvePhoneCode'],
  'user.markGuideSeen': [userCtrl, 'markGuideSeen'],

  // Cron routes (定时任务)
  'cron.downgradeExpiredTrials': [cronCtrl, 'downgradeExpiredTrials'],
  'cron.healthCheck': [cronCtrl, 'healthCheck'],

  // Tactic routes
  'tactic.save': [tacticCtrl, 'saveTactic'],
  'tactic.getTactics': [tacticCtrl, 'getTactics'],
  'tactic.getDetail': [tacticCtrl, 'getTacticDetail'],
  'tactic.delete': [tacticCtrl, 'deleteTactic'],
  'tactic.move': [tacticCtrl, 'moveTactic'],
  'tactic.duplicate': [tacticCtrl, 'duplicateTactic'],
  'tactic.getShareLink': [tacticCtrl, 'getShareLink'],
  'tactic.checkQuota': [tacticCtrl, 'checkQuota'],
  'tactic.getSharePreview': [tacticCtrl, 'getSharePreview'],
  'tactic.importFromImage': [tacticCtrl, 'importTacticFromImage'],
  'tactic.importStatus': [tacticCtrl, 'importTacticStatus'],

  // Folder routes
  'folder.create': [folderCtrl, 'createFolder'],
  'folder.delete': [folderCtrl, 'deleteFolder'],
  'folder.rename': [folderCtrl, 'renameFolder'],
  'folder.move': [folderCtrl, 'moveFolder'],

  // Message routes
  'message.send': [messageCtrl, 'sendMessage'],
  'message.getMessages': [messageCtrl, 'getMessages'],
  'message.handleAction': [messageCtrl, 'handleMessageAction'],

  // Feedback routes
  'feedback.submit': [feedbackCtrl, 'submitFeedback'],
  'feedback.getMyList': [feedbackCtrl, 'getMyFeedbackList'],

  // Public library routes
  'public.getFolders': [publicCtrl, 'getPublicFolders'],
  'public.submitTactic': [publicCtrl, 'submitToPublic'],
  'public.getLibrary': [publicCtrl, 'getPublicLibrary'],
  'public.revokeTactic': [publicCtrl, 'revokePublicTactic'],

  // Team core routes
  'team.create': [teamCtrl, 'createTeam'],
  'team.update': [teamCtrl, 'updateTeam'],
  'team.searchTournaments': [teamCtrl, 'searchTournaments'],
  'team.getInfo': [teamCtrl, 'getTeamInfo'],
  'team.getMyTeams': [teamCtrl, 'getMyTeams'],
  'team.applyForOfficial': [teamCtrl, 'applyForOfficial'],
  'team.inviteMember': [teamCtrl, 'inviteMember'],
  'team.acceptInvite': [teamCtrl, 'acceptInvite'],
  'team.getMembers': [teamCtrl, 'getTeamMembers'],
  'team.removeMember': [teamCtrl, 'removeTeamMember'],
  'team.updateMemberRole': [teamCtrl, 'updateMemberRole'],
  'team.updateJerseyNumber': [teamCtrl, 'updateJerseyNumber'],

  // Team invite-code join flow
  'team.joinByCode':         [teamCtrl, 'joinTeamByCode'],
  'team.approveJoinRequest': [teamCtrl, 'approveJoinRequest'],
  'team.rejectJoinRequest':  [teamCtrl, 'rejectJoinRequest'],

  // Team dissolution lifecycle
  'team.requestDissolve': [teamCtrl, 'requestDissolveTeam'],
  'team.revokeDissolve': [teamCtrl, 'revokeDissolveTeam'],
  'team.confirmDissolve': [teamCtrl, 'confirmDissolveTeam'],
  'team.executeDissolve': [teamCtrl, 'executeDissolveTeam'],
  'team.dailyMaintenance': [teamCtrl, 'dailyMaintenance'],

  // Team extensions
  'team.addNotice': [teamCtrl, 'addTeamNotice'],
  'team.getNotices': [teamCtrl, 'getTeamNotices'],
  'team.deleteNotice': [teamCtrl, 'deleteTeamNotice'],
  'team.addDiscussion': [teamCtrl, 'addTeamDiscussion'],
  'team.getDiscussions': [teamCtrl, 'getTeamDiscussions'],
  'team.deleteDiscussion': [teamCtrl, 'deleteTeamDiscussion'],
  'team.submitTactic': [teamCtrl, 'submitTeamTactic'],
  'team.auditTactic': [teamCtrl, 'auditTeamTactic'],
  'team.getLibrary': [teamCtrl, 'getTeamLibrary'],
  'team.revokeTactic': [teamCtrl, 'revokeTeamTactic'],
  'team.createFolder': [teamCtrl, 'createTeamFolder'],
  'team.getFolders': [teamCtrl, 'getTeamFolders'],
  'team.renameFolder': [teamCtrl, 'renameTeamFolder'],
  'team.deleteFolder': [teamCtrl, 'deleteTeamFolder'],
  'team.moveTactic': [teamCtrl, 'moveTeamTactic'],
  'team.addTacticComment': [teamCtrl, 'addTeamTacticComment'],
  'team.getTacticComments': [teamCtrl, 'getTeamTacticComments'],
  'team.deleteTacticComment': [teamCtrl, 'deleteTeamTacticComment'],

  // Team training
  'team.createTraining': [teamCtrl, 'createTeamTraining'],
  'team.getTrainings': [teamCtrl, 'getTeamTrainings'],
  'team.updateTrainingAttendance': [teamCtrl, 'updateTrainingAttendance'],
  'team.markAttendance': [teamCtrl, 'markAttendance'],
  'team.getTrainingDetail': [teamCtrl, 'getTrainingDetail'],
  'team.updateTraining': [teamCtrl, 'updateTeamTraining'],
  'team.deleteTraining': [teamCtrl, 'deleteTeamTraining'],

  // Team tournament
  'team.createTournament': [teamCtrl, 'createTournament'],
  'team.getTournaments': [teamCtrl, 'getTournaments'],
  'team.getPublicTournaments': [teamCtrl, 'getPublicTournaments'],
  'team.updateTournament': [teamCtrl, 'updateTournament'],
  'team.deleteTournament': [teamCtrl, 'deleteTournament'],
  'team.joinTournament': [teamCtrl, 'joinTournament'],
  'team.leaveTournament': [teamCtrl, 'leaveTournament'],
  'team.swapGameSides': [teamCtrl, 'swapGameSides'],
  'team.confirmGame': [teamCtrl, 'confirmGame'],
  'team.getGamePlayerStats': [teamCtrl, 'getGamePlayerStats'],
  'team.updateGamePlayerStatus': [teamCtrl, 'updateGamePlayerStatus'],

  // Team game
  'team.createGame': [teamCtrl, 'createGame'],
  'team.getGames': [teamCtrl, 'getGames'],
  'team.updateGameStatus': [teamCtrl, 'updateGameStatus'],
  'team.updateGameScore': [teamCtrl, 'updateGameScore'],
  'team.deleteGame': [teamCtrl, 'deleteGame'],
  'team.updateGameInfo': [teamCtrl, 'updateGameInfo'],
  'team.updateGamePossession': [teamCtrl, 'updateGamePossession'],

  // Team templates
  'team.createTemplate': [teamCtrl, 'createTeamTemplate'],
  'team.getTemplates': [teamCtrl, 'getTeamTemplates'],
  'team.getTemplateDetail': [teamCtrl, 'getTemplateDetail'],
  'team.updateTemplate': [teamCtrl, 'updateTeamTemplate'],
  'team.deleteTemplate': [teamCtrl, 'deleteTeamTemplate'],

  // Activity routes
  'activity.logBatch': [activityCtrl, 'logActivityBatch'],

  // Stats routes
  'stats.generateDaily': [statsCtrl, 'generateDailyStats'],

  // AI analysis routes (V4)
  'ai.v4.submitAnalysis': [ai2Ctrl, 'submitAiAnalysis'],
  'ai.v4.getAnalysisList': [ai2Ctrl, 'getAiAnalysisList'],
  'ai.v4.getAnalysisDetail': [ai2Ctrl, 'getAiAnalysisDetail'],
  'ai.v4.deleteAnalysis': [ai2Ctrl, 'deleteAiAnalysis'],
  'ai.v4.createFolder': [ai2Ctrl, 'createAiFolder'],
  'ai.v4.getFolders': [ai2Ctrl, 'getAiFolders'],
  'ai.v4.deleteFolder': [ai2Ctrl, 'deleteAiFolder'],
  'ai.v4.moveAnalysis': [ai2Ctrl, 'moveAiAnalysis'],
  'ai.v4.moveFolder': [ai2Ctrl, 'moveAiFolder'],
  'ai.v4.updateAnalysis': [ai2Ctrl, 'updateAiAnalysis'],
  'ai.v4.savePendingAnalysis': [ai2Ctrl, 'savePendingAnalysis'],
  'ai.v4.startAnalysis': [ai2Ctrl, 'startAnalysis'],

  // Tournament HUD clip classification
  'ai.clip.submit': [clipAnalysisCtrl, 'submitClip'],
  'ai.clip.getForGame': [clipAnalysisCtrl, 'getForGame'],
  'ai.clip.getPublicForGame': [clipAnalysisCtrl, 'getPublicForGame'],
  'ai.clip.getPlayUrl': [clipAnalysisCtrl, 'getPlayUrl'],
  'ai.clip.deleteClip': [clipAnalysisCtrl, 'deleteClip'],
  'ai.clip.delete': [clipAnalysisCtrl, 'deleteByTournament'],

  // Sync routes
  'sync.pull': [syncCtrl, 'pull'],

  // Subscription / Payment routes
  'subscription.listPlans':           [planService,  'listActivePlans'],
  'subscription.createOrder':         [orderService, 'createOrder'],
  'subscription.createEntrustOrder':  [orderService, 'createEntrustOrder'],
  'subscription.getUserSubscription': [subService,   'getUserSubscription'],
  'subscription.processAutoRenewals': [subService,   'processAutoRenewals']
};

exports.main = async (event, context) => {
  const startTime = Date.now();
  try {
    const wxContext = cloud.getWXContext() || {};
    const openId = wxContext.OPENID || 'N/A';

    let type = event.type;
    if (!type && event.triggerName) {
        if (event.triggerName === 'dailyMaintenanceTrigger') {
            type = 'team.dailyMaintenance';
        } else {
            type = 'stats.generateDaily'; // Fallback for legacy trigger
        }
    }
    if (typeof type === 'string') type = type.trim();

    // Log Incoming Request
    console.log(`[Dispatcher] >>> REQ [${type}] | User: ${openId}`);

    // Look up route in mapping table
    const route = routeMap[type];
    if (!route) {
      console.warn(`[Dispatcher] Unknown action: ${type}`);
      return { success: false, errCode: 'UNKNOWN_ACTION', errMsg: `Unknown action: ${type}` };
    }

    const [controller, methodName] = route;
    if (!controller || !controller[methodName] || typeof controller[methodName] !== 'function') {
      console.error(`[Dispatcher] Invalid route: ${type} -> ${methodName}`);
      return { success: false, errCode: 'INVALID_ROUTE', errMsg: 'Route not found.' };
    }

    // Execute the handler
    const result = await controller[methodName](event);

    // Log Completion and Performance
    const duration = Date.now() - startTime;
    if (duration > 1500) {
        console.warn(`[Perf] Slow Action: ${type} took ${duration}ms`);
    } else {
        console.log(`[Dispatcher] <<< RES [${type}] | ${duration}ms`);
    }

    return result;
  } catch (err) {
    const duration = Date.now() - startTime;
    console.error(`[Dispatcher] !!! CRITICAL ERROR [${event.type}] (${duration}ms):`, err.message, err.stack);
    return { success: false, errCode: 'SYSTEM_ERROR', errMsg: 'Internal Request Failed.' };
  }
};
