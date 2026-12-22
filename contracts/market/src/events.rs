use soroban_sdk::{contractevent, Address, Symbol};

use crate::types::{Outcome, Side};

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Opened {
    #[topic]
    pub id: u32,
    #[topic]
    pub creator: Address,
    pub asset: Symbol,
    pub level: i128,
    pub deadline: u64,
    pub window: u64,
    pub seed: i128,
    pub chance: i128,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Bought {
    #[topic]
    pub id: u32,
    #[topic]
    pub who: Address,
    pub side: Side,
    pub paid: i128,
    pub tickets: i128,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sold {
    #[topic]
    pub id: u32,
    #[topic]
    pub who: Address,
    pub side: Side,
    pub tickets: i128,
    pub received: i128,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Settled {
    #[topic]
    pub id: u32,
    #[topic]
    pub asset: Symbol,
    pub outcome: Outcome,
    pub level: i128,
    pub average: Option<i128>,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Claimed {
    #[topic]
    pub id: u32,
    #[topic]
    pub who: Address,
    pub amount: i128,
}
