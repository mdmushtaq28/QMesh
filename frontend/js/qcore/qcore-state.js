/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-state.js
 * Description: Central application state container, diff engine, and score calculator.
 */

window.QCoreState = {
    // Backend state snapshot
    metrics: {
        sent: 0,
        received: 0,
        lost: 0,
        permanently_lost: 0,
        byzantine_injected: 0,
        byzantine_detected: 0,
        byzantine_lost_pre_verify: 0,
        retransmissions: 0,
        erasure_recoveries: 0,
        verify_times: [],
        kem_handshake_ms: [],
        forged_sent: 0,
        forged_rejected: 0,
        forged_lost: 0,
        accepted_forgeries: 0,
        heartbeat_rejected: 0,
        partition_events: 0,
        nodes: []
    },
    previousMetrics: null,
    
    devices: [],
    auditEvents: [],
    lastAuditSeq: -1,
    
    // Connectivity
    backendOnline: false,
    lastSeenTimestamp: 0,
    
    // Calculated metrics
    systemIntegrity: 100.0,
    reliabilityScore: 100.0,
    resilienceScore: {
        total: 98.7,
        confidentiality: 100.0,
        authenticity: 98.5,
        delivery: 97.2,
        recovery: 98.9,
        availability: 99.0
    },
    threatLevel: "NORMAL", // NORMAL, DEGRADED, ATTACK, PARTITION, RECOVERY
    
    // UI & Camera Selection
    selectedNodeId: null,
    selectedEventId: null,
    activeThreat: null, // "byzantine", "forged_heartbeat", "partition", null
    
    // Mode Flags
    demoMode: false,
    introActive: true,
    
    // Accessibility / Performance settings
    settings: {
        reducedMotion: false,
        highContrast: false,
        pauseEffects: false,
        bloomEnabled: true
    },

    // Subscriptions
    _listeners: [],

    subscribe(fn) {
        if (typeof fn === 'function') {
            this._listeners.push(fn);
        }
    },

    notify(eventType, data) {
        for (const listener of this._listeners) {
            try {
                listener(eventType, data, this);
            } catch (e) {
                console.error("[QCoreState] Listener execution error:", e);
            }
        }
    },

    updateMetrics(newMetrics) {
        if (!newMetrics) return;
        this.previousMetrics = this.metrics ? JSON.parse(JSON.stringify(this.metrics)) : null;
        this.metrics = newMetrics;
        this.backendOnline = true;
        this.lastSeenTimestamp = Date.now();
        
        this.calculateScores();
        this.detectMetricDiffs();
        
        this.notify("metrics_updated", { current: this.metrics, previous: this.previousMetrics });
    },

    updateAuditLog(newLog) {
        if (!Array.isArray(newLog)) return;
        const newEvents = [];
        for (const item of newLog) {
            const seq = item?.record?.seq ?? -1;
            if (seq > this.lastAuditSeq) {
                newEvents.push(item);
                if (seq > this.lastAuditSeq) {
                    this.lastAuditSeq = seq;
                }
            }
        }
        if (newEvents.length > 0) {
            this.auditEvents = newLog;
            this.notify("audit_log_appended", { newEvents, fullLog: newLog });
        }
    },

    updateDevices(deviceList) {
        if (Array.isArray(deviceList)) {
            this.devices = deviceList;
            this.notify("devices_updated", { devices: this.devices });
        }
    },

    setOffline() {
        if (this.backendOnline) {
            this.backendOnline = false;
            this.notify("backend_offline", {});
        }
    },

    calculateScores() {
        const m = this.metrics;
        const sent = m.sent || 0;
        const received = m.received || 0;
        const lost = m.lost || 0;
        const permLost = m.permanently_lost || 0;
        const erasure = m.erasure_recoveries || 0;
        const byzInjected = m.byzantine_injected || 0;
        const byzDetected = m.byzantine_detected || 0;
        const forgedSent = m.forged_sent || 0;
        const acceptedForgeries = m.accepted_forgeries || 0;

        // Reliability score: percentage of sent packets successfully received or recovered
        if (sent === 0) {
            this.reliabilityScore = 100.0;
        } else {
            const effectiveLoss = Math.max(0, lost - erasure);
            const netDelivered = Math.max(0, sent - effectiveLoss);
            this.reliabilityScore = Math.min(100.0, Math.max(0.0, (netDelivered / sent) * 100));
        }

        // Confidentiality: ML-KEM-768 quantum resistance (100% unless handshake failures)
        const confidentiality = 100.0;

        // Authenticity: ML-DSA-44 signature verification & HMAC heartbeats
        let authenticity = 100.0;
        if (forgedSent > 0) {
            authenticity = Math.max(0.0, ((forgedSent - acceptedForgeries) / forgedSent) * 100);
        }
        if (acceptedForgeries > 0) {
            authenticity = Math.max(0.0, authenticity - 25.0);
        }

        // Delivery: Packet throughput & loss resilience
        const totalAttempts = sent + lost;
        const delivery = totalAttempts === 0 ? 100.0 : Math.max(0.0, ((sent - permLost) / totalAttempts) * 100);

        // Recovery: Erasure recovery efficiency
        const recovery = lost === 0 ? 100.0 : Math.min(100.0, (erasure / lost) * 100);

        // Availability: Active online nodes ratio
        let availability = 100.0;
        if (m.nodes && m.nodes.length > 0) {
            const connectedCount = m.nodes.filter(n => n.status === "connected").length;
            availability = (connectedCount / m.nodes.length) * 100;
        }

        // System Integrity (weighted average)
        this.systemIntegrity = Math.round((
            confidentiality * 0.25 +
            authenticity * 0.25 +
            delivery * 0.20 +
            recovery * 0.15 +
            availability * 0.15
        ) * 10) / 10;

        this.resilienceScore = {
            total: this.systemIntegrity,
            confidentiality: Math.round(confidentiality * 10) / 10,
            authenticity: Math.round(authenticity * 10) / 10,
            delivery: Math.round(delivery * 10) / 10,
            recovery: Math.round(recovery * 10) / 10,
            availability: Math.round(availability * 10) / 10
        };

        // Threat Level Evaluation
        let hasPartition = m.nodes && m.nodes.some(n => n.status === "partitioned");
        let hasAttack = (byzInjected > (this.previousMetrics?.byzantine_injected || 0)) ||
                        (forgedSent > (this.previousMetrics?.forged_sent || 0)) ||
                        acceptedForgeries > 0;
        let hasDegraded = m.nodes && m.nodes.some(n => n.status === "degraded");

        if (hasPartition) {
            this.threatLevel = "PARTITION";
        } else if (hasAttack) {
            this.threatLevel = "ATTACK";
        } else if (hasDegraded) {
            this.threatLevel = "DEGRADED";
        } else {
            this.threatLevel = "NORMAL";
        }
    },

    detectMetricDiffs() {
        if (!this.previousMetrics) return;

        const prev = this.previousMetrics;
        const curr = this.metrics;

        // Byzantine Injection Diff
        if (curr.byzantine_injected > prev.byzantine_injected) {
            const count = curr.byzantine_injected - prev.byzantine_injected;
            this.notify("event_byzantine_attack", { count });
        }

        // Forged Heartbeat Diff
        if (curr.forged_sent > prev.forged_sent || curr.forged_rejected > prev.forged_rejected) {
            this.notify("event_forged_heartbeat", {
                sent: curr.forged_sent - prev.forged_sent,
                rejected: curr.forged_rejected - prev.forged_rejected
            });
        }

        // Partition Diff
        if (curr.partition_events > prev.partition_events) {
            this.notify("event_partition", { count: curr.partition_events - prev.partition_events });
        }

        // Packet Loss Diff
        if (curr.lost > prev.lost) {
            this.notify("event_packet_lost", { count: curr.lost - prev.lost });
        }

        // Erasure Recovery Diff
        if (curr.erasure_recoveries > prev.erasure_recoveries) {
            this.notify("event_erasure_recovery", { count: curr.erasure_recoveries - prev.erasure_recoveries });
        }

        // Retransmission Diff
        if (curr.retransmissions > prev.retransmissions) {
            this.notify("event_retransmission", { count: curr.retransmissions - prev.retransmissions });
        }
    }
};
