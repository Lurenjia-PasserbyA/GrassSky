/**
 * TSL 节点松类型别名。
 * 说明：three 的 TSL 类型体操对三元/条件返回的节点推断过严（vec3 被宽化为 vec4、uniform 的 .x 丢失），
 *       在着色器组合层用 TslNode（any）承接中间表达式，保持运行期不变、避免与库类型定义缠斗。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TslNode = any;
