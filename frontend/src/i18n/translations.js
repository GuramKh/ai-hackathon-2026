export const COPY = {
  en: {
    brandSubtitle: 'Autonomous AI CFO & Treasury Agent',
    docTitle: 'FinPilot — Autonomous AI CFO & Treasury Agent',
    liveRunStarted: 'Agent run started.',
    liveRunFinished: 'Agent run finished. CFO summary updated.',
    liveApprovalRequired: 'Agent run paused: CFO approval required.',
    liveRunFailed: 'Agent run did not complete.',
    streamEndedError: 'The connection to the agent ended before the run finished. Check the run status before retrying.',
    approvalFailedReply: 'The approval could not be completed; no transfer was executed.',
    tbcModeLabel: 'TBC',
    llmLabel: 'LLM',
    solanaPillLabel: 'SOLANA',
    solanaTreasuryTitle: 'Solana Devnet Treasury (Cross-Border Settlement)',
    solanaBalanceLabel: 'Devnet Treasury Balance',
    solanaAddressLabel: 'Treasury Public Address',
    solanaDevnetOnlyNote: 'Strictly Devnet-only · Ed25519 signing via Node crypto',
    solanaExplorerAddressLabel: 'Explorer',
    solanaFaucetButton: 'Devnet Faucet ↗',
    solanaFaucetCopiedHint: 'Address copied! Paste on faucet.solana.com to fund Devnet SOL.',
    solanaAirdropButton: 'Request Devnet Airdrop',
    solanaAirdropBusy: 'Requesting...',
    solanaRecentTxsLabel: 'Recent Devnet Transactions',
    solanaClusterLabel: 'Solana Cluster',
    solanaRecipientLabel: 'Recipient Address',
    solanaMemoLabel: 'Settlement Memo',
    solanaGuardrailsPassed: 'Solana Guardrails Passed',
    solanaApprovalTitle: 'Human-in-the-Loop Solana Payout Approval Required',
    solanaApprovalSubtitle: 'Execution is paused. Base58 address & Devnet balance guardrails passed.',
    solanaApprovalApprovedTitle: 'Solana Devnet Payout Broadcast',
    solanaApprovalApprovedSubtitle: 'CFO approved and FinPilot signed & submitted the transaction on Solana Devnet.',
    solanaExecutedBanner: 'Broadcast on Solana Devnet',
    solanaSignatureLabel: 'Tx Signature',
    solanaExplorerTxLabel: 'View on Solana Explorer (Devnet)',
    copyLabel: 'Copy',
    copiedLabel: 'Copied!',
    historyButtonLabel: 'Open run history',
    historyTitle: 'Run History',
    historyEmpty: 'No saved runs yet. Execute a command or demo chip to record history.',
    historyClearButton: 'Clear History',
    historyExportButton: 'Export Audit Log (JSON)',
    historySelectAll: 'Select All',
    historyDeselectAll: 'Deselect All',
    historySelectedLabel: 'selected',
    historyCloseLabel: 'Close history drawer',
    historyEventsLabel: 'events',
    historyStatuses: {
      completed: 'Completed',
      approved: 'Approved',
      rejected: 'Rejected',
      pending: 'Awaiting Approval',
      error: 'Blocked / Error',
      failed: 'Failed',
      cancelled: 'Interrupted',
    },
    offlineBanner: 'Backend unreachable — start the API server with `cd backend && npm start`.',
    requestErrorBanner: 'Request failed',
    liquidityTitle: 'Multi-Currency Liquidity & Risk Overview',
    loadingBalances: 'Loading TBC account balances...',
    accountLabel: 'Primary Operating IBAN',
    currentBalance: 'Current Balance',
    availableBalance: 'Available Balance',
    overdraftBadge: 'Overdraft Limit',
    blockedBadge: 'Blocked / Restricted',
    healthyBadge: 'Liquid & Unencumbered',
    riskAlertsTitle: 'Active Treasury Risk Alerts',
    fxStripTitle: 'Consolidated GEL Net Worth & Live FX',
    fxModeLabel: 'FX',
    consolidatedCurrent: 'Consolidated Cash (GEL)',
    consolidatedAvailable: 'Available Liquidity (GEL)',
    tbcBuyBasis: 'TBC Buy',
    nbgBasis: 'NBG Official',
    tbcBuyLabel: 'TBC Buy',
    tbcSellLabel: 'TBC Sell',
    nbgOfficialLabel: 'NBG',
    spreadLabel: 'Spread',
    severityLabels: {
      high: 'HIGH',
      medium: 'MEDIUM',
      low: 'LOW',
    },
    recentMovementsTitle: 'Recent Account Movements',
    commandTitle: 'FinPilot Command Center',
    commandPlaceholder: 'Ask FinPilot to audit liquidity, pay Georgian taxes, or prepare a batch payout...',
    runButton: 'Run Agent',
    runningButton: 'Running...',
    demoChipsLabel: '1-Click Hackathon Demo Scenarios',
    demoChips: [
      {
        id: 'audit',
        label: 'Audit accounts & flag risks',
        prompt: 'Audit accounts and flag risks',
      },
      {
        id: 'treasury',
        label: 'Pay 1,500 GEL tax (Treasury 101001000)',
        prompt: 'Pay 1500 GEL tax to treasury 101001000',
      },
      {
        id: 'batch',
        label: 'Prepare batch vendor & payroll payout',
        prompt: 'Prepare batch vendor & payroll payout',
      },
      {
        id: 'fx',
        label: 'Compare FX rates & GEL net worth',
        prompt: 'Compare FX rates & GEL net worth',
      },
      {
        id: 'solana-payout',
        label: 'Pay contractor 0.01 SOL (Solana Devnet)',
        prompt: 'Pay contractor 0.01 SOL to 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU (Solana Devnet)',
      },
      {
        id: 'solana-guardrail',
        label: 'Test Solana guardrail (invalid payout error)',
        prompt: 'Send 9999 SOL to invalid-address on Solana Devnet',
      },
      {
        id: 'low-auto-approve',
        label: 'Auto-approve 100 GEL (LOW)',
        prompt: 'Transfer 100 GEL from GE48TB7873440574631292 to GE29TB7777777777777777 for office supplies',
      },
      {
        id: 'medium-escalate',
        label: 'Escalate unverified IBAN (MEDIUM)',
        prompt: 'Transfer 100 GEL from GE48TB7873440574631292 to GE29TB9999999999999999 for office supplies',
      },
    ],
    assistantTitle: 'FinPilot CFO Summary',
    emptyAssistant: 'Run a command or click a demo scenario above to watch FinPilot reason and call TBC BIS tools live.',
    traceTitle: 'Live Agent Reasoning & Tool-Call Trace',
    traceEmpty: 'SSE events will stream here in real time.',
    payloadToggle: 'Inspect JSON payload',
    riskPolicyLabel: 'Risk Policy',
    riskAutoApprovedLabel: 'Auto-Approved',
    riskEscalatedLabel: 'Escalated',
    riskReasonsLabel: 'Policy Rationale',
    riskLevelLabels: {
      low: 'LOW RISK',
      medium: 'MEDIUM RISK',
      high: 'HIGH RISK',
    },
    approvalTitle: 'Human-in-the-Loop Transfer Approval Required',
    approvalSubtitle: 'Execution is paused. TBC BIS pre-flight guardrails passed.',
    approvalApprovedTitle: 'Transfer Approved & Submitted',
    approvalApprovedSubtitle: 'CFO approved this payment and FinPilot submitted it to TBC BIS.',
    approvalRejectedTitle: 'Transfer Rejected',
    approvalRejectedSubtitle: 'Payment was cancelled before submission to TBC BIS.',
    guardrailsPassed: 'TBC Guardrails Passed',
    statusApprovedBadge: 'Approved & Submitted',
    statusRejectedBadge: 'Rejected',
    statusFailedBadge: 'Execution Failed',
    approvalFailedTitle: 'Transfer Execution Failed',
    tbcReferenceLabel: 'TBC Reference',
    transferType: 'Transfer Type',
    debitIban: 'Debit IBAN',
    creditIban: 'Credit IBAN',
    treasuryCode: 'Treasury Code',
    totalAmount: 'Total Amount',
    orderCount: 'Orders',
    batchName: 'Batch Name',
    reasonPlaceholder: 'Optional CFO approval or rejection note...',
    approveButton: 'Approve & Execute',
    rejectButton: 'Reject',
    submittingButton: 'Submitting...',
    executedBanner: 'Submitted to TBC BIS',
    rejectedBanner: 'Transfer Rejected — Not Submitted',
    refreshLabel: 'Refresh',
    invoiceTitle: 'Invoice-to-Payment (PDF / Image)',
    invoiceToggleShow: 'Upload Invoice',
    invoiceToggleHide: 'Hide',
    invoiceDropHint: 'Drop a PDF, PNG, JPG, or WebP invoice here — or click to browse',
    invoiceParsing: 'Analyzing invoice document...',
    invoiceUnsupportedError: 'Unsupported file type. Please upload PDF, PNG, JPEG, or WebP.',
    invoiceReadError: 'Could not read the selected file.',
    invoiceRailTbc: 'TBC BIS',
    invoiceRailSolana: 'Solana Devnet',
    invoiceModeGemini: 'Gemini Vision',
    invoiceModeFallback: 'Fallback',
    invoiceVendorLabel: 'Vendor',
    invoiceNumberLabel: 'Invoice #',
    invoiceAmountLabel: 'Amount',
    invoiceDestinationLabel: 'Destination',
    invoiceDueDateLabel: 'Due Date',
    invoiceDescriptionLabel: 'Description',
    invoiceRiskPreFlight: 'Pre-Flight Risk',
    invoiceAutoApproveHint: 'Auto-Approved',
    invoiceHitlHint: 'HITL Approval',
    invoicePayButton: 'Pay with FinPilot',
    invoiceClearButton: 'Clear',
    invoiceEmptyError: 'The selected file is empty. Please upload a valid invoice.',
    invoiceInvalidPdf: 'The selected file is not a valid PDF document.',
    invoiceInvalidImage: 'The selected file is not a valid PNG, JPEG or WebP image.',
    invoiceTooLarge: 'The file is too large. Maximum invoice size is 4.5 MB.',
    invoiceIncomplete: 'Could not extract the required payment details from this document; payment is disabled. Missing:',
    invoiceAlreadyPaidBadge: 'Already paid',
    invoiceAlreadyPaid: 'This invoice was already paid; payment is disabled to prevent a duplicate.',
    invoicePaymentInProgressBadge: 'Payment in progress',
    invoicePaidBadge: 'Paid',
    invoicePaidSuccess: 'Invoice paid successfully.',
    invoicePaymentInProgress: 'A payment for this invoice is being executed right now; payment is disabled to prevent a duplicate.',
    invoiceSuspicious: 'Payment is disabled: these invoice fields contain unexpected text (an amount, IBAN or wallet address). Check the original invoice:',
    invoiceAlreadyPaidAt: 'Paid at',
    invoiceAlreadyPaidRef: 'Reference',
    solanaUnavailable: 'Solana Devnet treasury data is currently unavailable.',
    solanaStale: 'Could not refresh Solana data — the balance shown may be out of date.',
    balancesUnavailable: 'Could not load TBC account balances.',
    retryLabel: 'Retry',
    modeUnknown: 'unknown',
    langCode: 'en',
    transferTypeLabels: {
      TransferToOwnAccount: 'Transfer to Own Account',
      TransferWithinBank: 'Transfer Within TBC Bank',
      TreasuryTransfer: 'Georgian State Treasury Transfer',
      TransferToOtherBankNationalCurrency: 'Domestic Bank Transfer (GEL)',
      TransferToOtherBankForeignCurrency: 'International Wire (FX)',
      'Single Transfer Import': 'Single Transfer',
      'Batch Transfer Import': 'Batch Transfer',
    },
    eventLabels: {
      run_started: 'run_started',
      plan: 'plan',
      tool_call: 'tool_call',
      tool_result: 'tool_result',
      risk_alert: 'risk_alert',
      risk_auto_approved: 'risk_auto_approved',
      approval_required: 'approval_required',
      approval_resolved: 'approval_resolved',
      assistant_message: 'assistant_message',
      run_completed: 'run_completed',
      error: 'error',
    },
  },
  ka: {
    brandSubtitle: 'ავტონომიური AI CFO და ხაზინის აგენტი',
    docTitle: 'FinPilot — ავტონომიური AI CFO და ხაზინის აგენტი',
    liveRunStarted: 'აგენტმა მუშაობა დაიწყო.',
    liveRunFinished: 'აგენტმა მუშაობა დაასრულა. CFO-ს შეჯამება განახლდა.',
    liveApprovalRequired: 'აგენტი შეჩერდა: საჭიროა CFO-ს დადასტურება.',
    liveRunFailed: 'აგენტის მუშაობა არ დასრულდა.',
    streamEndedError: 'აგენტთან კავშირი გაწყდა მუშაობის დასრულებამდე. განმეორებამდე შეამოწმეთ ოპერაციის სტატუსი.',
    approvalFailedReply: 'დადასტურება ვერ შესრულდა; გადარიცხვა არ განხორციელებულა.',
    tbcModeLabel: 'TBC',
    llmLabel: 'LLM',
    solanaPillLabel: 'SOLANA',
    solanaTreasuryTitle: 'Solana Devnet ხაზინა (საერთაშორისო ანგარიშსწორება)',
    solanaBalanceLabel: 'Devnet ხაზინის ბალანსი',
    solanaAddressLabel: 'ხაზინის საჯარო მისამართი',
    solanaDevnetOnlyNote: 'მხოლოდ Devnet · Ed25519 ხელმოწერა Node crypto-ით',
    solanaExplorerAddressLabel: 'Explorer',
    solanaFaucetButton: 'Devnet ონკანი ↗',
    solanaFaucetCopiedHint: 'მისამართი დაკოპირდა! ჩასვით faucet.solana.com-ზე Devnet SOL-ის მისაღებად.',
    solanaAirdropButton: 'Devnet Airdrop მოთხოვნა',
    solanaAirdropBusy: 'იგზავნება...',
    solanaRecentTxsLabel: 'ბოლო Devnet ტრანზაქციები',
    solanaClusterLabel: 'Solana ქსელი',
    solanaRecipientLabel: 'მიმღების მისამართი',
    solanaMemoLabel: 'დანიშნულება',
    solanaGuardrailsPassed: 'Solana ვალიდაცია წარმატებულია',
    solanaApprovalTitle: 'საჭიროა Solana გადარიცხვის დადასტურება (HITL)',
    solanaApprovalSubtitle: 'გადარიცხვა დაპაუზებულია. Base58 მისამართისა და Devnet ბალანსის შემოწმება წარმატებულია.',
    solanaApprovalApprovedTitle: 'Solana Devnet გადარიცხვა გაიგზავნა',
    solanaApprovalApprovedSubtitle: 'CFO-მ დაადასტურა და FinPilot-მა ხელმოწერილი ტრანზაქცია გააგზავნა Solana Devnet-ზე.',
    solanaExecutedBanner: 'გაიგზავნა Solana Devnet-ზე',
    solanaSignatureLabel: 'ტრანზაქციის ხელმოწერა',
    solanaExplorerTxLabel: 'ნახვა Solana Explorer-ზე (Devnet)',
    copyLabel: 'კოპირება',
    copiedLabel: 'დაკოპირდა!',
    historyButtonLabel: 'ისტორიის გახსნა',
    historyTitle: 'გაშვებების ისტორია',
    historyEmpty: 'შენახული გაშვებები ჯერ არ არის. გაუშვით ბრძანება ან დემო სცენარი.',
    historyClearButton: 'ისტორიის გასუფთავება',
    historyExportButton: 'აუდიტის ლოგის ექსპორტი (JSON)',
    historySelectAll: 'ყველას მონიშვნა',
    historyDeselectAll: 'მონიშვნის მოხსნა',
    historySelectedLabel: 'მონიშნული',
    historyCloseLabel: 'ისტორიის დახურვა',
    historyEventsLabel: 'მოვლენა',
    historyStatuses: {
      completed: 'დასრულებული',
      approved: 'დადასტურებული',
      rejected: 'უარყოფილი',
      pending: 'მოლოდინში',
      error: 'შეცდომა / დაბლოკილი',
      failed: 'ვერ შესრულდა',
      cancelled: 'შეწყვეტილი',
    },
    offlineBanner: 'სერვერთან კავშირი ვერ დამყარდა — გაუშვით `cd backend && npm start`.',
    requestErrorBanner: 'მოთხოვნა ვერ შესრულდა',
    liquidityTitle: 'მულტისავალუტო ლიკვიდობა და რისკების მიმოხილვა',
    loadingBalances: 'იტვირთება TBC ანგარიშების ბალანსები...',
    accountLabel: 'ძირითადი საოპერაციო IBAN',
    currentBalance: 'მიმდინარე ბალანსი',
    availableBalance: 'ხელმისაწვდომი ბალანსი',
    overdraftBadge: 'ოვერდრაფტის ლიმიტი',
    blockedBadge: 'დაბლოკილი თანხა',
    healthyBadge: 'თავისუფალი ლიკვიდობა',
    riskAlertsTitle: 'აქტიური ხაზინის რისკები',
    fxStripTitle: 'კონსოლიდირებული GEL ლიკვიდობა და ვალუტის კურსები',
    fxModeLabel: 'FX',
    consolidatedCurrent: 'მიმდინარე ნაშთი (GEL)',
    consolidatedAvailable: 'ხელმისაწვდომი ლიკვიდობა (GEL)',
    tbcBuyBasis: 'TBC ყიდვა',
    nbgBasis: 'NBG ოფიციალური',
    tbcBuyLabel: 'TBC ყიდვა',
    tbcSellLabel: 'TBC გაყიდვა',
    nbgOfficialLabel: 'NBG',
    spreadLabel: 'სპრედი',
    severityLabels: {
      high: 'მაღალი',
      medium: 'საშუალო',
      low: 'დაბალი',
    },
    recentMovementsTitle: 'ბოლო საბანკო ოპერაციები',
    commandTitle: 'FinPilot მართვის პანელი',
    commandPlaceholder: 'მიუთითეთ დავალება: ანგარიშების აუდიტი, საბიუჯეტო გადასახადი ან ბეჩ გადარიცხვა...',
    runButton: 'გაშვება',
    runningButton: 'მუშავდება...',
    demoChipsLabel: '1-კლიკიანი ჰაკათონის დემო სცენარები',
    demoChips: [
      {
        id: 'audit',
        label: 'შეამოწმე ანგარიშები და რისკები',
        prompt: 'შეამოწმე ანგარიშები და რისკები',
      },
      {
        id: 'treasury',
        label: 'გადაიხადე საშემოსავლო 1500 ლარი (101001000)',
        prompt: 'გადაიხადე საშემოსავლო 1500 ლარი (101001000)',
      },
      {
        id: 'batch',
        label: 'მოამზადე ხელფასების ბეჩ გადარიცხვა',
        prompt: 'მოამზადე ხელფასების ბეჩ გადარიცხვა',
      },
      {
        id: 'fx',
        label: 'შეადარე ვალუტის კურსები და ჯამური GEL ლიკვიდობა',
        prompt: 'შეადარე ვალუტის კურსები და ჯამური GEL ლიკვიდობა',
      },
      {
        id: 'solana-payout',
        label: 'გადაუხადე კონტრაქტორს 0.01 SOL (Solana Devnet)',
        prompt: 'გადაუხადე კონტრაქტორს 0.01 SOL მისამართზე 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU (Solana Devnet)',
      },
      {
        id: 'solana-guardrail',
        label: 'შეამოწმე Solana დაცვა (შეცდომის სცენარი)',
        prompt: 'შეამოწმე Solana დაცვა (შეცდომის სცენარი): გადარიცხე 9999 SOL არასწორ მისამართზე',
      },
      {
        id: 'low-auto-approve',
        label: '100 GEL ავტო-დასტური (LOW)',
        prompt: 'Transfer 100 GEL from GE48TB7873440574631292 to GE29TB7777777777777777 for office supplies',
      },
      {
        id: 'medium-escalate',
        label: 'არავერიფიცირებული IBAN (MEDIUM)',
        prompt: 'Transfer 100 GEL from GE48TB7873440574631292 to GE29TB9999999999999999 for office supplies',
      },
    ],
    assistantTitle: 'FinPilot CFO შეჯამება',
    emptyAssistant: 'გაუშვით ბრძანება ან აირჩიეთ დემო სცენარი TBC BIS ინსტრუმენტების ლაივ შესრულების სანახავად.',
    traceTitle: 'აგენტის მსჯელობა და Tool-Call ტრეისი (SSE)',
    traceEmpty: 'SSE მოვლენები რეალურ დროში გამოჩნდება აქ.',
    payloadToggle: 'JSON მონაცემების ნახვა',
    riskPolicyLabel: 'რისკის პოლიტიკა',
    riskAutoApprovedLabel: 'ავტო-დამტკიცებული',
    riskEscalatedLabel: 'ესკალირებული',
    riskReasonsLabel: 'პოლიტიკის დასაბუთება',
    riskLevelLabels: {
      low: 'დაბალი რისკი',
      medium: 'საშუალო რისკი',
      high: 'მაღალი რისკი',
    },
    approvalTitle: 'საჭიროა ადამიანის დადასტურება (HITL)',
    approvalSubtitle: 'გადარიცხვა დაპაუზებულია. TBC BIS ვალიდაცია წარმატებით გაიარა.',
    approvalApprovedTitle: 'გადარიცხვა დადასტურდა და გაიგზავნა',
    approvalFailedTitle: 'გადარიცხვის შესრულება ჩაიშალა',
    statusFailedBadge: 'შესრულება ჩაიშალა',
    approvalApprovedSubtitle: 'CFO-მ დაადასტურა დავალება და FinPilot-მა გადაგზავნა TBC BIS-ში.',
    approvalRejectedTitle: 'გადარიცხვა უარყოფილია',
    approvalRejectedSubtitle: 'გადარიცხვა გაუქმდა TBC BIS-ში გაგზავნამდე.',
    guardrailsPassed: 'TBC ვალიდაცია წარმატებულია',
    statusApprovedBadge: 'დადასტურებულია',
    statusRejectedBadge: 'უარყოფილია',
    tbcReferenceLabel: 'TBC რეფერენსი',
    transferType: 'გადარიცხვის ტიპი',
    debitIban: 'გამგზავნი IBAN',
    creditIban: 'მიმღები IBAN',
    treasuryCode: 'სახაზინო კოდი',
    totalAmount: 'ჯამური თანხა',
    orderCount: 'დავალებები',
    batchName: 'ბეჩის დასახელება',
    reasonPlaceholder: 'არასავალდებულო CFO კომენტარი...',
    approveButton: 'დადასტურება და შესრულება',
    rejectButton: 'უარყოფა',
    submittingButton: 'იგზავნება...',
    executedBanner: 'გაიგზავნა TBC BIS-ში',
    rejectedBanner: 'გადარიცხვა უარყოფილია',
    refreshLabel: 'განახლება',
    invoiceTitle: 'ინვოისიდან გადახდა (PDF / სურათი)',
    invoiceToggleShow: 'ინვოისის ატვირთვა',
    invoiceToggleHide: 'დამალვა',
    invoiceDropHint: 'ჩააგდეთ PDF, PNG, JPG ან WebP ინვოისი აქ — ან დააჭირეთ ასარჩევად',
    invoiceParsing: 'მიმდინარეობს ინვოისის ანალიზი...',
    invoiceUnsupportedError: 'ფაილის ფორმატი მხარდაჭერილი არ არის. ატვირთეთ PDF, PNG, JPEG ან WebP.',
    invoiceReadError: 'არჩეული ფაილის წაკითხვა ვერ მოხერხდა.',
    invoiceRailTbc: 'TBC BIS',
    invoiceRailSolana: 'Solana Devnet',
    invoiceModeGemini: 'Gemini Vision',
    invoiceModeFallback: 'Fallback',
    invoiceVendorLabel: 'მომწოდებელი',
    invoiceNumberLabel: 'ინვოისი #',
    invoiceAmountLabel: 'თანხა',
    invoiceDestinationLabel: 'მიმღები',
    invoiceDueDateLabel: 'ვადა',
    invoiceDescriptionLabel: 'დანიშნულება',
    invoiceRiskPreFlight: 'წინასწარი რისკი',
    invoiceAutoApproveHint: 'ავტო-დამტკიცება',
    invoiceHitlHint: 'HITL დადასტურება',
    invoicePayButton: 'გადაიხადე FinPilot-ით',
    invoiceClearButton: 'გასუფთავება',
    invoiceEmptyError: 'არჩეული ფაილი ცარიელია. ატვირთეთ სწორი ინვოისი.',
    invoiceInvalidPdf: 'არჩეული ფაილი არ არის სწორი PDF დოკუმენტი.',
    invoiceInvalidImage: 'არჩეული ფაილი არ არის სწორი PNG, JPEG ან WebP სურათი.',
    invoiceTooLarge: 'ფაილი ძალიან დიდია. ინვოისის მაქსიმალური ზომაა 4.5 MB.',
    invoiceIncomplete: 'დოკუმენტიდან გადახდის აუცილებელი მონაცემები ვერ ამოვიღეთ; გადახდა გამორთულია. აკლია:',
    invoiceAlreadyPaidBadge: 'უკვე გადახდილია',
    invoiceAlreadyPaid: 'ეს ინვოისი უკვე გადახდილია; განმეორებითი გადახდის თავიდან ასაცილებლად გადახდა გამორთულია.',
    invoicePaymentInProgressBadge: 'გადახდა მიმდინარეობს',
    invoicePaidBadge: 'გადახდილია',
    invoicePaidSuccess: 'ინვოისი წარმატებით გადაიხადა.',
    invoicePaymentInProgress: 'ამ ინვოისის გადახდა ახლა სრულდება; განმეორებითი გადახდის თავიდან ასაცილებლად გადახდა გამორთულია.',
    invoiceSuspicious: 'გადახდა გამორთულია: ინვოისის ამ ველებში მოულოდნელი ტექსტია (თანხა, IBAN ან საფულის მისამართი). გადაამოწმეთ ორიგინალი ინვოისი:',
    invoiceAlreadyPaidAt: 'გადახდის დრო',
    invoiceAlreadyPaidRef: 'ცნობა',
    solanaUnavailable: 'Solana Devnet ხაზინის მონაცემები ამჟამად მიუწვდომელია.',
    solanaStale: 'Solana მონაცემები ვერ განახლდა — ნაჩვენები ბალანსი შეიძლება მოძველებული იყოს.',
    balancesUnavailable: 'TBC ანგარიშების ბალანსები ვერ ჩაიტვირთა.',
    retryLabel: 'ხელახლა ცდა',
    modeUnknown: 'უცნობი',
    langCode: 'ka',
    transferTypeLabels: {
      TransferToOwnAccount: 'საკუთარ ანგარიშზე გადარიცხვა',
      TransferWithinBank: 'შიდა საბანკო გადარიცხვა (TBC)',
      TreasuryTransfer: 'საბიუჯეტო / სახაზინო გადარიცხვა',
      TransferToOtherBankNationalCurrency: 'სხვა ბანკში გადარიცხვა (GEL)',
      TransferToOtherBankForeignCurrency: 'საერთაშორისო გადარიცხვა (FX)',
      'Single Transfer Import': 'ერთჯერადი გადარიცხვა',
      'Batch Transfer Import': 'ბეჩ გადარიცხვა',
    },
    eventLabels: {
      run_started: 'გაშვება',
      plan: 'გეგმა',
      tool_call: 'ინსტრუმენტი',
      tool_result: 'შედეგი',
      risk_alert: 'რისკი',
      risk_auto_approved: 'ავტო-დამტკიცება',
      approval_required: 'დადასტურება',
      approval_resolved: 'გადაწყვეტილება',
      assistant_message: 'შეჯამება',
      run_completed: 'დასრულდა',
      error: 'შეცდომა',
    },
  },
};

export function formatMoney(amount, currency) {
  if (typeof amount !== 'number' || Number.isNaN(amount)) return '—';
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency ? `${formatted} ${currency}` : formatted;
}

export function localizeRiskAlert(alert, lang) {
  if (!alert) return { title: '', message: '' };
  const ka = lang === 'ka';
  const code = alert.code || '';
  const ccy = alert.currency || '';
  const iban = alert.iban || alert.accountNumber || '';
  const amt = typeof alert.amount === 'number' ? alert.amount.toLocaleString('en-US') : '';
  const cur = typeof alert.currentBalance === 'number' ? alert.currentBalance.toLocaleString('en-US') : '';
  const avail = typeof alert.availableBalance === 'number' ? alert.availableBalance.toLocaleString('en-US') : '';

  if (code.endsWith('BLOCKED_FUNDS')) {
    return ka
      ? {
          title: `დაბლოკილი ${ccy} თანხა (${amt} ${ccy})`,
          message: `${amt} ${ccy} დაბლოკილია ანგარიშზე ${iban} (მიმდინარე ${cur} vs ხელმისაწვდომი ${avail}).`,
        }
      : {
          title: `Blocked ${ccy} Funds (${amt} ${ccy})`,
          message: `${amt} ${ccy} is blocked on ${iban} (current ${cur} vs available ${avail}).`,
        };
  }

  if (code.endsWith('OVERDRAFT_EXPOSURE')) {
    return ka
      ? {
          title: `${ccy} ოვერდრაფტის ლიმიტი (${amt} ${ccy})`,
          message: `ხელმისაწვდომი ${ccy} ბალანსი (${avail}) შეიცავს ${amt} ${ccy} ოვერდრაფტის ლიმიტს საკუთარ ნაშთზე ზემოთ (${cur}).`,
        }
      : {
          title: `${ccy} Overdraft Exposure (${amt} ${ccy})`,
          message: `Available ${ccy} balance (${avail}) includes a ${amt} ${ccy} overdraft limit above cash balance (${cur}).`,
        };
  }

  return { title: alert.title || '', message: alert.message || '' };
}

const RISK_REASON_KA = [
  [/^Read-only treasury inspection$/, () => 'მხოლოდ წაკითხვის ოპერაცია'],
  [/^Batch multi-order payout always requires CFO approval$/, () => 'ბეჩ გადარიცხვა ყოველთვის საჭიროებს CFO-ს დადასტურებას'],
  [/^No transfer orders supplied/, () => 'გადარიცხვის დავალება არ არის მითითებული — უსაფრთხოების ესკალაცია'],
  [/^Multiple orders \((\d+)\)/, (m) => `რამდენიმე დავალება (${m[1]}) ერთ მოთხოვნაში საჭიროებს CFO-ს დადასტურებას`],
  [/^Invalid or non-positive transfer amount$/, () => 'არასწორი ან არადადებითი თანხა'],
  [/^Amount \(([^)]+)\) exceeds 5,000 GEL/, (m) => `თანხა (${m[1]}) აღემატება 5,000 GEL მაღალი რისკის ზღვარს`],
  [/^Amount \(([^)]+)\) exceeds 500 GEL/, (m) => `თანხა (${m[1]}) აღემატება 500 GEL ავტო-დამტკიცების ზღვარს`],
  [/^Non-GEL currency \(([^)]+)\)/, (m) => `არა-GEL ვალუტა (${m[1]}) საჭიროებს CFO-ს დადასტურებას`],
  [/^Transfer type \(([^)]+)\) requires human approval$/, (m) => `გადარიცხვის ტიპი (${m[1]}) საჭიროებს ადამიანის დადასტურებას`],
  [/^Unverified recipient IBAN/, () => 'გადაუმოწმებელი მიმღების IBAN — საჭიროებს ადამიანის დადასტურებას'],
  [/^Missing or blank transfer description/, () => 'დანიშნულება არ არის მითითებული — საჭიროებს ადამიანის დადასტურებას'],
  [/^Requested amount does not match user prompt/, () => 'მოთხოვნილი თანხა არ ემთხვევა მომხმარებლის ბრძანებას — შესაძლო AI ჰალუცინაცია'],
  [/^Micro-transfer <= 500 GEL/, () => 'მიკრო-გადარიცხვა ≤ 500 GEL გადამოწმებულ მომწოდებელზე; ყველა შემოწმება წარმატებულია'],
  [/^Invalid or non-positive SOL payout amount$/, () => 'არასწორი ან არადადებითი SOL თანხა'],
  [/^Payout \(([^)]+)\) exceeds 0\.05 SOL/, (m) => `გადახდა (${m[1]}) აღემატება 0.05 SOL მაღალი რისკის ზღვარს`],
  [/^Payout \(([^)]+)\) exceeds 0\.005 SOL/, (m) => `გადახდა (${m[1]}) აღემატება 0.005 SOL ავტო-დამტკიცების ზღვარს`],
  [/^Unverified Solana recipient/, () => 'გადაუმოწმებელი Solana მიმღები — საჭიროებს ადამიანის დადასტურებას'],
  [/^Missing or blank settlement memo/, () => 'დანიშნულება (memo) არ არის მითითებული — საჭიროებს ადამიანის დადასტურებას'],
  [/^Requested SOL amount does not match user prompt/, () => 'მოთხოვნილი SOL თანხა არ ემთხვევა ბრძანებას — შესაძლო AI ჰალუცინაცია'],
  [/^Micro-payout <= 0\.005 SOL/, () => 'მიკრო-გადახდა ≤ 0.005 SOL გადამოწმებულ კონტრაქტორზე; ყველა შემოწმება წარმატებულია'],
  [/^Unclassified mutating tool/, () => 'არაკლასიფიცირებული ოპერაცია — საჭიროებს ადამიანის დადასტურებას'],
];

/** Translates deterministic risk-policy reason strings (English from the backend). */
export function localizeRiskReason(reason, lang) {
  const text = String(reason || '');
  if (lang !== 'ka') return text;
  for (const [pattern, render] of RISK_REASON_KA) {
    const m = text.match(pattern);
    if (m) return render(m);
  }
  return text;
}

export function localizeTransferType(type, t) {
  if (!type) return '—';
  return t?.transferTypeLabels?.[type] || type;
}

export function localizeTraceEvent(ev, lang) {
  const ka = lang === 'ka';
  switch (ev.type) {
    case 'run_started':
      return ka
        ? `გაშვება ${ev.runId} დაიწყო (TBC: ${ev.tbcMode}, LLM: ${ev.llmProvider})`
        : `Run ${ev.runId} started (TBC: ${ev.tbcMode}, LLM: ${ev.llmProvider})`;
    case 'plan':
      return ev.message || (ka ? `ეტაპი ${ev.step} გეგმა` : `Step ${ev.step} plan`);
    case 'tool_call':
      return ka
        ? `გამოძახება: ${ev.toolName}${ev.requiresApproval ? ' [საჭიროებს დადასტურებას]' : ''}`
        : `Calling ${ev.toolName}${ev.requiresApproval ? ' [APPROVAL REQUIRED]' : ''}`;
    case 'tool_result':
      return ka
        ? `${ev.toolName} ${ev.ok ? 'წარმატებით შესრულდა' : 'ჩაიშალა'}`
        : `${ev.toolName} ${ev.ok ? 'succeeded' : 'failed'}`;
    case 'risk_alert':
      return ev.alert
        ? localizeRiskAlert(ev.alert, lang).title
        : ka
          ? 'გამოვლინდა ხაზინის რისკი'
          : 'Treasury risk detected';
    case 'risk_auto_approved':
      return ka
        ? `დაბალი რისკი — ავტომატურად დამტკიცდა: ${ev.toolName}`
        : `Low-risk policy auto-approved: ${ev.toolName}`;
    case 'approval_required':
      return ka
        ? `დაპაუზდა ადამიანის დადასტურებისთვის (${ev.approval?.approvalId}) — ${ev.approval?.toolName}`
        : `Paused for HITL approval (${ev.approval?.approvalId}) — ${ev.approval?.toolName}`;
    case 'approval_resolved':
      return ka
        ? `დადასტურება ${ev.approvalId}: ${ev.decision === 'approve' ? 'დამტკიცდა' : 'უარყოფილია'}${ev.reason ? ` — ${ev.reason}` : ''}`
        : `Approval ${ev.approvalId} ${ev.decision === 'approve' ? 'APPROVED' : 'REJECTED'}${ev.reason ? `: ${ev.reason}` : ''}`;
    case 'assistant_message':
      return ev.content
        ? ev.content.slice(0, 140) + (ev.content.length > 140 ? '…' : '')
        : ka
          ? 'ასისტენტის პასუხი'
          : 'Assistant response';
    case 'run_completed':
      return ka ? `გაშვება დასრულდა (${ev.status})` : `Run finished (${ev.status})`;
    case 'error':
      return ev.message || (ka ? 'შესრულების შეცდომა' : 'Execution error');
    default:
      return ev.type;
  }
}
