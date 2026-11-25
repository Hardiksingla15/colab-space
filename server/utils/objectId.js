const mongoose = require("mongoose");

function isObjectId(value) {
    if (typeof value !== "string" || !mongoose.Types.ObjectId.isValid(value)) {
        return false;
    }

    return new mongoose.Types.ObjectId(value).toString() === value;
}

module.exports = { isObjectId };
