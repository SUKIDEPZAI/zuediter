use serde::{Deserialize, Serialize};

pub const DEFAULT_MAX_HISTORY: usize = 100;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HistorySummary {
    pub can_undo: bool,
    pub can_redo: bool,
    pub undo_count: usize,
    pub redo_count: usize,
    pub max_entries: usize,
}

#[derive(Clone, Debug)]
pub struct HistoryStack<T: Clone + PartialEq> {
    undo_stack: Vec<T>,
    redo_stack: Vec<T>,
    max_entries: usize,
    pending_before: Option<T>,
}

impl<T: Clone + PartialEq> Default for HistoryStack<T> {
    fn default() -> Self {
        Self::new(DEFAULT_MAX_HISTORY)
    }
}

impl<T: Clone + PartialEq> HistoryStack<T> {
    pub fn new(max_entries: usize) -> Self {
        Self {
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            max_entries: max_entries.max(1),
            pending_before: None,
        }
    }

    pub fn record(&mut self, before: T) {
        if self.undo_stack.len() >= self.max_entries {
            self.undo_stack.remove(0);
        }
        self.undo_stack.push(before);
        self.redo_stack.clear();
    }

    pub fn begin_transaction(&mut self, current: T) {
        if self.pending_before.is_none() {
            self.pending_before = Some(current);
        }
    }

    pub fn commit_transaction(&mut self, current: &T) -> bool {
        if let Some(before) = self.pending_before.take() {
            if &before != current {
                self.record(before);
                return true;
            }
        }
        false
    }

    pub fn cancel_transaction(&mut self) -> Option<T> {
        self.pending_before.take()
    }

    pub fn undo(&mut self, current: T) -> Option<T> {
        self.pending_before = None;
        let prev = self.undo_stack.pop()?;
        if self.redo_stack.len() >= self.max_entries {
            self.redo_stack.remove(0);
        }
        self.redo_stack.push(current);
        Some(prev)
    }

    pub fn redo(&mut self, current: T) -> Option<T> {
        self.pending_before = None;
        let next = self.redo_stack.pop()?;
        if self.undo_stack.len() >= self.max_entries {
            self.undo_stack.remove(0);
        }
        self.undo_stack.push(current);
        Some(next)
    }

    pub fn clear(&mut self) {
        self.undo_stack.clear();
        self.redo_stack.clear();
        self.pending_before = None;
    }

    pub fn can_undo(&self) -> bool {
        !self.undo_stack.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo_stack.is_empty()
    }

    pub fn summary(&self) -> HistorySummary {
        HistorySummary {
            can_undo: self.can_undo(),
            can_redo: self.can_redo(),
            undo_count: self.undo_stack.len(),
            redo_count: self.redo_stack.len(),
            max_entries: self.max_entries,
        }
    }
}
