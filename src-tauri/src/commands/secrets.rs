//! API keys (docs/ai/providers.md "Provider abstraction", CLAUDE.md rule 8).
//!
//! Keys live ONLY in the OS credential store (Windows Credential Manager) — never in SQLite,
//! `localStorage` or logs. The frontend refers to a key by an `account` name (`ai_providers.key_ref`),
//! reads it with `secrets_get` right before a request and drops it afterwards. The account name is
//! validated here, so a compromised webview cannot address anything but this app's own entries.
//!
//! The store sits behind a small trait so the logic (name checks, "missing is not an error") is
//! tested against an in-memory implementation instead of the real credential manager.

#[cfg(test)]
use std::collections::HashMap;
#[cfg(test)]
use std::sync::Mutex;

use tauri::State;

/// The service name every entry is stored under (Credential Manager "target" prefix).
pub const SERVICE: &str = "com.lifelikegame.app";
const MAX_ACCOUNT_LEN: usize = 64;
/// Windows allows 2560 bytes per credential; API keys are far shorter.
const MAX_SECRET_BYTES: usize = 2048;

/// Something that can keep named secrets. `get` returns `None` for a name that was never stored.
pub trait SecretStore: Send + Sync {
    fn set(&self, account: &str, value: &str) -> Result<(), String>;
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    /// Deleting a missing entry succeeds: the goal ("no key is stored") already holds.
    fn delete(&self, account: &str) -> Result<(), String>;
}

/// The real store: the operating system's credential manager through the `keyring` crate.
pub struct KeyringStore;

impl KeyringStore {
    fn entry(account: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, account).map_err(|e| e.to_string())
    }
}

impl SecretStore for KeyringStore {
    fn set(&self, account: &str, value: &str) -> Result<(), String> {
        Self::entry(account)?
            .set_password(value)
            .map_err(|e| e.to_string())
    }

    fn get(&self, account: &str) -> Result<Option<String>, String> {
        match Self::entry(account)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    fn delete(&self, account: &str) -> Result<(), String> {
        match Self::entry(account)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

/// In-memory store for tests.
#[cfg(test)]
#[derive(Default)]
pub struct MemoryStore(Mutex<HashMap<String, String>>);

#[cfg(test)]
impl SecretStore for MemoryStore {
    fn set(&self, account: &str, value: &str) -> Result<(), String> {
        self.0
            .lock()
            .map_err(|e| e.to_string())?
            .insert(account.to_owned(), value.to_owned());
        Ok(())
    }

    fn get(&self, account: &str) -> Result<Option<String>, String> {
        Ok(self
            .0
            .lock()
            .map_err(|e| e.to_string())?
            .get(account)
            .cloned())
    }

    fn delete(&self, account: &str) -> Result<(), String> {
        self.0.lock().map_err(|e| e.to_string())?.remove(account);
        Ok(())
    }
}

/// Managed Tauri state wrapping the store in use.
pub struct SecretsState(pub Box<dyn SecretStore>);

impl SecretsState {
    pub fn native() -> Self {
        Self(Box::new(KeyringStore))
    }
}

/// `ai-provider-<id>`: ASCII letters, digits, `-`, `_` and `.`; no path or separator characters.
pub fn is_safe_account(account: &str) -> bool {
    !account.is_empty()
        && account.len() <= MAX_ACCOUNT_LEN
        && !account.starts_with('.')
        && account
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

fn check_account(account: &str) -> Result<(), String> {
    if is_safe_account(account) {
        Ok(())
    } else {
        Err("invalid secret name".into())
    }
}

/// Stores (or replaces) a secret.
#[tauri::command]
pub fn secrets_set(
    account: String,
    value: String,
    state: State<'_, SecretsState>,
) -> Result<(), String> {
    check_account(&account)?;
    let value = value.trim();
    if value.is_empty() || value.len() > MAX_SECRET_BYTES {
        return Err("the key is empty or too long".into());
    }
    state.0.set(&account, value)
}

/// Returns a secret, or `None` when nothing is stored under that name.
#[tauri::command]
pub fn secrets_get(
    account: String,
    state: State<'_, SecretsState>,
) -> Result<Option<String>, String> {
    check_account(&account)?;
    state.0.get(&account)
}

/// Whether a secret exists, without handing its value to the webview.
#[tauri::command]
pub fn secrets_has(account: String, state: State<'_, SecretsState>) -> Result<bool, String> {
    check_account(&account)?;
    Ok(state.0.get(&account)?.is_some())
}

/// Removes a secret (a missing one is fine).
#[tauri::command]
pub fn secrets_delete(account: String, state: State<'_, SecretsState>) -> Result<(), String> {
    check_account(&account)?;
    state.0.delete(&account)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_names_are_restricted() {
        assert!(is_safe_account(
            "ai-provider-0192f3a4-7b1c-7000-8000-123456789abc"
        ));
        assert!(is_safe_account("a_b.c-1"));
        assert!(!is_safe_account(""));
        assert!(!is_safe_account(".hidden"));
        assert!(!is_safe_account("a/b"));
        assert!(!is_safe_account("a\\b"));
        assert!(!is_safe_account("a b"));
        assert!(!is_safe_account("ключ"));
        assert!(!is_safe_account(&"x".repeat(MAX_ACCOUNT_LEN + 1)));
        assert!(is_safe_account(&"x".repeat(MAX_ACCOUNT_LEN)));
    }

    #[test]
    fn store_round_trip() {
        let store = MemoryStore::default();
        assert_eq!(store.get("k").unwrap(), None);
        store.set("k", "secret").unwrap();
        assert_eq!(store.get("k").unwrap().as_deref(), Some("secret"));
        store.set("k", "newer").unwrap();
        assert_eq!(store.get("k").unwrap().as_deref(), Some("newer"));
        store.delete("k").unwrap();
        assert_eq!(store.get("k").unwrap(), None);
    }

    #[test]
    fn deleting_a_missing_secret_is_not_an_error() {
        let store = MemoryStore::default();
        assert!(store.delete("never-stored").is_ok());
    }

    #[test]
    fn check_account_rejects_bad_names_before_touching_the_store() {
        assert!(check_account("ok-name").is_ok());
        assert!(check_account("../escape").is_err());
    }

    /// The native store is only exercised on Windows machines that have a credential manager; the
    /// round trip uses a throw-away name and cleans up after itself.
    #[cfg(windows)]
    #[test]
    fn native_store_round_trip() {
        let store = KeyringStore;
        let account = "llg-test-native-store";
        store.set(account, "value-123").unwrap();
        assert_eq!(store.get(account).unwrap().as_deref(), Some("value-123"));
        store.delete(account).unwrap();
        assert_eq!(store.get(account).unwrap(), None);
        assert!(store.delete(account).is_ok());
    }
}
