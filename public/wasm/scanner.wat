(module
 (type $0 (func (param i32 i32 i32 i32 i32 i32) (result i32)))
 (type $1 (func (param i32 i32 i32) (result i32)))
 (type $2 (func (param i32 i32 i32 i32) (result i32)))
 (type $3 (func (result i32)))
 (global $wasm/assembly/index/memoryUsageNote i32 (i32.const 0))
 (memory $0 0)
 (export "scoreResumeAts" (func $wasm/assembly/index/scoreResumeAts))
 (export "scoreResumeImpact" (func $wasm/assembly/index/scoreResumeImpact))
 (export "scoreResumeStructure" (func $wasm/assembly/index/scoreResumeStructure))
 (export "scoreJobMatch" (func $wasm/assembly/index/scoreJobMatch))
 (export "jaccardHashSimilarity" (func $wasm/assembly/index/jaccardHashSimilarity))
 (export "getScratchOffset" (func $wasm/assembly/index/getScratchOffset))
 (export "memoryUsageNote" (global $wasm/assembly/index/memoryUsageNote))
 (export "memory" (memory $0))
 (func $wasm/assembly/index/scoreResumeAts (param $0 i32) (param $1 i32) (param $2 i32) (param $3 i32) (param $4 i32) (param $5 i32) (result i32)
  local.get $0
  i32.const 900
  i32.le_s
  local.get $0
  i32.const 250
  i32.ge_s
  i32.and
  if (result i32)
   i32.const 40
  else
   local.get $0
   i32.const 250
   i32.lt_s
   local.get $0
   i32.const 120
   i32.ge_s
   i32.and
   if (result i32)
    i32.const 32
   else
    i32.const 30
    i32.const 24
    i32.const 20
    local.get $0
    i32.const 0
    i32.gt_s
    select
    local.get $0
    i32.const 1400
    i32.le_s
    local.get $0
    i32.const 900
    i32.gt_s
    i32.and
    select
   end
  end
  local.get $1
  i32.const 1
  i32.shl
  local.tee $0
  i32.const 20
  i32.gt_s
  if (result i32)
   i32.const 20
  else
   local.get $0
  end
  i32.add
  local.set $0
  local.get $2
  i32.const 3
  i32.mul
  local.tee $1
  i32.const 15
  i32.gt_s
  if (result i32)
   i32.const 15
  else
   local.get $1
  end
  local.get $0
  i32.add
  i32.const 10
  local.get $3
  local.get $3
  i32.const 10
  i32.gt_s
  select
  i32.add
  local.set $0
  local.get $4
  i32.const 1
  i32.shl
  local.tee $1
  i32.const 10
  i32.gt_s
  if (result i32)
   i32.const 10
  else
   local.get $1
  end
  local.get $0
  i32.add
  local.set $0
  block $__inlined_func$wasm/assembly/index/clampScore (result i32)
   i32.const 0
   local.get $5
   i32.const 120
   i32.ge_s
   if (result i32)
    local.get $0
    i32.const 5
    i32.add
   else
    local.get $0
    i32.const 2
    i32.add
    local.get $0
    local.get $5
    i32.const 0
    i32.gt_s
    select
   end
   local.tee $0
   i32.const 0
   i32.lt_s
   br_if $__inlined_func$wasm/assembly/index/clampScore
   drop
   i32.const 100
   local.get $0
   i32.const 100
   i32.gt_s
   br_if $__inlined_func$wasm/assembly/index/clampScore
   drop
   local.get $0
  end
 )
 (func $wasm/assembly/index/scoreResumeImpact (param $0 i32) (param $1 i32) (param $2 i32) (result i32)
  local.get $0
  i32.const 3
  i32.shl
  local.tee $0
  i32.const 45
  i32.gt_s
  if (result i32)
   i32.const 45
  else
   local.get $0
  end
  i32.const 15
  i32.add
  local.set $0
  local.get $1
  i32.const 1
  i32.shl
  local.tee $1
  i32.const 25
  i32.gt_s
  if (result i32)
   i32.const 25
  else
   local.get $1
  end
  local.get $0
  i32.add
  local.set $0
  block $__inlined_func$wasm/assembly/index/clampScore$1 (result i32)
   i32.const 0
   local.get $2
   i32.const 1
   i32.shl
   local.tee $1
   i32.const 15
   i32.gt_s
   if (result i32)
    i32.const 15
   else
    local.get $1
   end
   local.get $0
   i32.add
   local.tee $0
   i32.const 0
   i32.lt_s
   br_if $__inlined_func$wasm/assembly/index/clampScore$1
   drop
   i32.const 100
   local.get $0
   i32.const 100
   i32.gt_s
   br_if $__inlined_func$wasm/assembly/index/clampScore$1
   drop
   local.get $0
  end
 )
 (func $wasm/assembly/index/scoreResumeStructure (param $0 i32) (param $1 i32) (param $2 i32) (result i32)
  (local $3 i32)
  local.get $0
  i32.const 10
  i32.mul
  local.tee $0
  i32.const 50
  i32.gt_s
  if (result i32)
   i32.const 50
  else
   local.get $0
  end
  i32.const 10
  i32.add
  local.set $0
  block $__inlined_func$wasm/assembly/index/clampScore$2 (result i32)
   i32.const 0
   local.get $1
   i32.const 200
   i32.ge_s
   if (result i32)
    local.get $0
    i32.const 15
    i32.add
   else
    local.get $0
    i32.const 8
    i32.add
    local.get $0
    local.get $1
    i32.const 80
    i32.ge_s
    select
   end
   i32.const 10
   i32.const 0
   local.get $2
   i32.const 1
   i32.and
   select
   local.tee $3
   i32.const 5
   i32.add
   local.get $3
   local.get $2
   i32.const 2
   i32.and
   select
   local.tee $3
   i32.const 10
   i32.add
   local.get $3
   local.get $2
   i32.const 4
   i32.and
   select
   i32.add
   local.tee $0
   i32.const 0
   i32.lt_s
   br_if $__inlined_func$wasm/assembly/index/clampScore$2
   drop
   i32.const 100
   local.get $0
   i32.const 100
   i32.gt_s
   br_if $__inlined_func$wasm/assembly/index/clampScore$2
   drop
   local.get $0
  end
 )
 (func $wasm/assembly/index/scoreJobMatch (param $0 i32) (param $1 i32) (param $2 i32) (param $3 i32) (param $4 i32) (param $5 i32) (result i32)
  block $__inlined_func$wasm/assembly/index/clampScore$3 (result i32)
   i32.const 0
   local.get $1
   i32.const 0
   i32.gt_s
   if (result i32)
    local.get $0
    i32.const 100
    i32.mul
    local.get $1
    i32.div_s
   else
    i32.const 60
   end
   i32.const 45
   i32.mul
   local.get $2
   i32.const 20
   i32.mul
   i32.add
   local.get $3
   i32.const 10
   i32.mul
   i32.add
   local.get $4
   i32.const 10
   i32.mul
   i32.add
   local.get $5
   i32.const 15
   i32.mul
   i32.add
   i32.const 100
   i32.div_s
   local.tee $0
   i32.const 0
   i32.lt_s
   br_if $__inlined_func$wasm/assembly/index/clampScore$3
   drop
   i32.const 100
   local.get $0
   i32.const 100
   i32.gt_s
   br_if $__inlined_func$wasm/assembly/index/clampScore$3
   drop
   local.get $0
  end
 )
 (func $wasm/assembly/index/jaccardHashSimilarity (param $0 i32) (param $1 i32) (param $2 i32) (param $3 i32) (result i32)
  (local $4 i32)
  (local $5 i32)
  (local $6 i32)
  (local $7 i32)
  (local $8 i32)
  (local $9 i32)
  (local $10 i32)
  (local $11 i32)
  (local $12 i32)
  local.get $1
  local.get $3
  i32.or
  i32.eqz
  if
   i32.const 0
   return
  end
  local.get $3
  i32.eqz
  local.get $1
  i32.eqz
  i32.or
  if
   i32.const 0
   return
  end
  loop $for-loop|0
   local.get $1
   local.get $5
   i32.gt_s
   if
    local.get $0
    local.get $5
    i32.const 2
    i32.shl
    i32.add
    i32.load
    local.set $12
    i32.const 0
    local.set $10
    i32.const 0
    local.set $6
    loop $for-loop|1
     local.get $5
     local.get $6
     i32.gt_s
     if
      block $for-break1
       local.get $0
       local.get $6
       i32.const 2
       i32.shl
       i32.add
       i32.load
       local.get $12
       i32.eq
       if
        i32.const 1
        local.set $10
        br $for-break1
       end
       local.get $6
       i32.const 1
       i32.add
       local.set $6
       br $for-loop|1
      end
     end
    end
    local.get $10
    i32.eqz
    if
     i32.const 0
     local.set $6
     loop $for-loop|2
      local.get $3
      local.get $6
      i32.gt_s
      if
       block $for-break2
        local.get $2
        local.get $6
        i32.const 2
        i32.shl
        i32.add
        i32.load
        local.get $12
        i32.eq
        if
         local.get $11
         i32.const 1
         i32.add
         local.set $11
         br $for-break2
        end
        local.get $6
        i32.const 1
        i32.add
        local.set $6
        br $for-loop|2
       end
      end
     end
    end
    local.get $5
    i32.const 1
    i32.add
    local.set $5
    br $for-loop|0
   end
  end
  loop $for-loop|3
   local.get $1
   local.get $7
   i32.gt_s
   if
    local.get $0
    local.get $7
    i32.const 2
    i32.shl
    i32.add
    i32.load
    local.set $10
    i32.const 0
    local.set $6
    i32.const 0
    local.set $5
    loop $for-loop|4
     local.get $5
     local.get $7
     i32.lt_s
     if
      block $for-break4
       local.get $0
       local.get $5
       i32.const 2
       i32.shl
       i32.add
       i32.load
       local.get $10
       i32.eq
       if
        i32.const 1
        local.set $6
        br $for-break4
       end
       local.get $5
       i32.const 1
       i32.add
       local.set $5
       br $for-loop|4
      end
     end
    end
    local.get $9
    local.get $9
    i32.const 1
    i32.add
    local.get $6
    select
    local.set $9
    local.get $7
    i32.const 1
    i32.add
    local.set $7
    br $for-loop|3
   end
  end
  loop $for-loop|5
   local.get $3
   local.get $8
   i32.gt_s
   if
    local.get $2
    local.get $8
    i32.const 2
    i32.shl
    i32.add
    i32.load
    local.set $6
    i32.const 0
    local.set $7
    i32.const 0
    local.set $5
    loop $for-loop|6
     local.get $5
     local.get $8
     i32.lt_s
     if
      block $for-break6
       local.get $2
       local.get $5
       i32.const 2
       i32.shl
       i32.add
       i32.load
       local.get $6
       i32.eq
       if
        i32.const 1
        local.set $7
        br $for-break6
       end
       local.get $5
       i32.const 1
       i32.add
       local.set $5
       br $for-loop|6
      end
     end
    end
    local.get $7
    i32.eqz
    if
     i32.const 0
     local.set $7
     i32.const 0
     local.set $5
     loop $for-loop|7
      local.get $1
      local.get $5
      i32.gt_s
      if
       block $for-break7
        local.get $0
        local.get $5
        i32.const 2
        i32.shl
        i32.add
        i32.load
        local.get $6
        i32.eq
        if
         i32.const 1
         local.set $7
         br $for-break7
        end
        local.get $5
        i32.const 1
        i32.add
        local.set $5
        br $for-loop|7
       end
      end
     end
     local.get $4
     local.get $4
     i32.const 1
     i32.add
     local.get $7
     select
     local.set $4
    end
    local.get $8
    i32.const 1
    i32.add
    local.set $8
    br $for-loop|5
   end
  end
  local.get $4
  local.get $9
  i32.add
  local.tee $0
  i32.eqz
  if
   i32.const 0
   return
  end
  local.get $11
  i32.const 100
  i32.mul
  local.get $0
  i32.div_s
 )
 (func $wasm/assembly/index/getScratchOffset (result i32)
  i32.const 1024
 )
)
