'use strict';

const _ = require('lodash');
const utils = require('./utils');

const serializer = module.exports;

const internals = {};

// The v3 SDK marshalls native Sets to SS / NS / BS based on their contents
internals.createSet = (value) => new Set(_.castArray(value));

const serialize = internals.serialize = {
  binary: function (value) {
    if (_.isString(value)) return utils.strToBin(value);
    return value;
  },
  date: function (value) {
    if (_.isDate(value)) return value.toISOString();
    return new Date(value).toISOString();
  },
  boolean: function (value) {
    return Boolean(value && value !== 'false');
  },
  stringSet: function (value) {
    return internals.createSet(value);
  },
  numberSet: function (value) {
    return internals.createSet(value);
  },
  binarySet: function (value) {
    let bins = value;
    if (!_.isArray(value)) bins = [value];
    const vals = _.map(bins, serialize.binary);
    return internals.createSet(vals);
  }
};

internals.deserializeAttribute = (value) => {
  if (_.isSet(value)) {
    return Array.from(value);
  } else {
    return value;
  }
};

internals.serializeAttribute = serializer.serializeAttribute = (value, type) => {
  if (!type) return value; // if type is unknown, possibly because its an dynamic key return given value
  if (_.isNull(value)) return null;

  switch (type) {
    case 'DATE':
      return serialize.date(value);
    case 'BOOL':
      return serialize.boolean(value);
    case 'B':
      return serialize.binary(value);
    case 'NS':
      return serialize.numberSet(value);
    case 'SS':
      return serialize.stringSet(value);
    case 'BS':
      return serialize.binarySet(value);
    default:
      return value;
  }
};

serializer.buildKey = (hashKey, rangeKey, schema) => {
  const obj = {};

  if (_.isPlainObject(hashKey)) {
    obj[schema.hashKey] = hashKey[schema.hashKey];

    if (schema.rangeKey && !_.isNull(hashKey[schema.rangeKey]) && !_.isUndefined(hashKey[schema.rangeKey])) {
      obj[schema.rangeKey] = hashKey[schema.rangeKey];
    }
    _.each(schema.globalIndexes, (keys) => {
      if (_.has(hashKey, keys.hashKey)) {
        obj[keys.hashKey] = hashKey[keys.hashKey];
      }

      if (_.has(hashKey, keys.rangeKey)) {
        obj[keys.rangeKey] = hashKey[keys.rangeKey];
      }
    });

    _.each(schema.secondaryIndexes, (keys) => {
      if (_.has(hashKey, keys.rangeKey)) {
        obj[keys.rangeKey] = hashKey[keys.rangeKey];
      }
    });
  } else {
    obj[schema.hashKey] = hashKey;

    if (schema.rangeKey && !_.isNull(rangeKey) && !_.isUndefined(rangeKey)) {
      obj[schema.rangeKey] = rangeKey;
    }
  }

  return serializer.serializeItem(schema, obj);
};

serializer.serializeItem = (schema, item, options) => {
  options = options || {};

  const serialize = (item, datatypes) => {
    datatypes = datatypes || {}; // null for objects without declared keys

    if (!item) return null;

    return _.reduce(item, (result, val, key) => {
      if (options.expected && _.isObject(val) && _.isBoolean(val.Exists)) {
        result[key] = val;
        return result;
      }

      if (_.isPlainObject(val)) {
        result[key] = serialize(val, datatypes[key]);
        return result;
      }

      const attr = internals.serializeAttribute(val, datatypes[key], options);

      if (!_.isNull(attr) || options.returnNulls) {
        if (options.expected) {
          result[key] = { Value: attr };
        } else {
          result[key] = attr;
        }
      }

      return result;
    }, {});
  };

  return serialize(item, schema._modelDatatypes);
};

serializer.serializeItemForUpdate = (schema, action, item) => {
  const datatypes = schema._modelDatatypes;

  const data = utils.omitPrimaryKeys(schema, item);
  return _.reduce(data, (result, value, key) => {
    if (_.isNull(value)) {
      result[key] = { Action: 'DELETE' };
    } else if (_.isPlainObject(value) && value.$add) {
      result[key] = { Action: 'ADD', Value: internals.serializeAttribute(value.$add, datatypes[key]) };
    } else if (_.isPlainObject(value) && value.$del) {
      result[key] = { Action: 'DELETE', Value: internals.serializeAttribute(value.$del, datatypes[key]) };
    } else {
      result[key] = { Action: action, Value: internals.serializeAttribute(value, datatypes[key]) };
    }

    return result;
  }, {});
};

serializer.deserializeItem = (item) => {
  if (_.isNull(item)) {
    return null;
  }

  const formatter = (data) => {
    let map = _.mapValues;

    if (_.isArray(data)) {
      map = _.map;
    }

    return map(data, (value) => {
      let result;

      if (_.isPlainObject(value)) {
        result = formatter(value);
      } else if (_.isArray(value)) {
        result = formatter(value);
      } else {
        result = internals.deserializeAttribute(value);
      }

      return result;
    });
  };

  return formatter(item);
};
